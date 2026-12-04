/**
 * 管理员用户管理 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/users.ts：鉴权（authMiddleware）、
 * 权限（requirePermission）、校验（contract input schema）、审计
 * （auditWriteMiddleware）全部由 procedure 中间件链接管，本文件只做：
 *
 * - 入参透传 / 形状映射（UI 旧入参 userId → 契约 id）
 * - ORPCError → ActionResult 错误码映射
 * - 少量 UI 组合逻辑（adminGetUser / adminGetDashboardStats 拼装多源数据）
 *
 * 错误映射表：UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / BAD_REQUEST /
 * RATE_LIMITED 原样透传，其余 ORPCError 归一 INTERNAL_ERROR。
 *
 * 例外：adminResetPassword 为 keep-internal（无 REST 面），保留 DAL 直调 +
 * requireAdminWithSession 现状。
 */
"use server";

import { revalidatePath } from "next/cache";

import { hashPassword } from "better-auth/crypto";

import { z } from "zod";

import { findAppAccountIdByLegacyUserId } from "@/data/app-account-detail";
import { listUserSessionsForAdmin } from "@/data/profile";
import { findBoundAccounts } from "@/data/users-oauth";
import { serverClient } from "@/lib/api/orpc.server";
import { requireSensitiveAdmin } from "@/lib/auth/admin-action-guard";
import { requireAdminWithSession } from "@/lib/auth/guards";
import { contractInput } from "@/lib/contract/input";
import { generateStrongPassword } from "@/lib/utils/password";

import { toActionResult, type ActionResult } from "./action-result";

/**
 * 管理员获取用户分页列表（薄壳：serverClient.users.list，入参透传）。
 *
 * @param input - 分页/搜索/筛选/排序参数（契约 userListQuerySchema 校验）
 */
export async function adminListUsers(input: unknown): Promise<ActionResult> {
  try {
    // 入参透传（契约 userListQuerySchema 校验接管；coerce 兼容 query 形状）
    const data = await serverClient.users.list(
      contractInput<Parameters<typeof serverClient.users.list>[0]>(input),
    );
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员获取用户详情（组合壳：serverClient.users.get + OAuth 账户/会话查询）。
 *
 * UI 组合逻辑：procedure 的 users.get 只回契约 userDetail DTO；管理端 UI 需要
 * OAuth 绑定与会话列表，此处追加 @/data 直查并拼入 data（形状为
 * { ...userDetail, oauthAccounts, recentSessions }——recentSessions 键名对齐
 * 页面 isUserDetail 守卫与 UserDetailRow 类型，勿改名）。
 *
 * @param userId - 用户 ID
 */
export async function adminGetUser(userId: string): Promise<ActionResult> {
  try {
    const user = await serverClient.users.get({ id: userId });
    // UI 组合逻辑：OAuth 绑定、目标用户会话、APP 账号反查（只读直查，不经 REST 面）
    const [oauthAccounts, sessions, appAccountId] = await Promise.all([
      findBoundAccounts(userId),
      listUserSessionsForAdmin(userId),
      findAppAccountIdByLegacyUserId(userId),
    ]);
    return {
      ok: true,
      data: { ...user, oauthAccounts, recentSessions: sessions, appAccountId },
    };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员修改用户角色（薄壳：serverClient.users.update）。
 *
 * UI 旧入参 { userId, role } → 契约 { id, role }（SELF/LAST_ADMIN/目录白名单
 * 均由 procedure 接管）。
 */
export async function adminUpdateUserRole(input: unknown): Promise<ActionResult> {
  try {
    const { userId, role } = contractInput<{ userId: string; role: string }>(input ?? {});
    const user = await serverClient.users.update({ id: userId, role });
    return { ok: true, data: user };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/** 修改用户姓名入参（A02：显示名 trim 1~80；与契约 name 上限 100 内收口） */
const UpdateUserNameSchema = z.strictObject({
  userId: z.string().min(1).describe("用户 ID"),
  displayName: z.string().trim().min(1).max(80).describe("用户显示名"),
});

/**
 * 管理员修改用户姓名（薄壳：serverClient.users.update 仅传 name）。
 *
 * 用户故事：作为平台管理员，我需要在用户卡片「编辑」里更正显示名（如入职改名），
 * 保存后立即反映到列表与详情。入参走 zod（trim 1~80），审计由 procedure 的
 * auditWriteMiddleware 统一记录（users.update → user.update）。
 */
export async function adminUpdateUserName(input: unknown): Promise<ActionResult> {
  const parsed = UpdateUserNameSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "姓名无效（1~80 字符）" },
    };
  }
  try {
    const user = await serverClient.users.update({
      id: parsed.data.userId,
      name: parsed.data.displayName,
    });
    try {
      // 详情页与列表页（含 RSC 缓存）同步失效；缓存失败不反报写入失败
      revalidatePath("/[locale]/admin/users/[id]", "page");
      revalidatePath("/[locale]/admin/users", "page");
    } catch {
      // 非请求上下文（脚本/单元测试）或缓存不可用：数据已落库
    }
    return { ok: true, data: user };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/**
 * 管理员启用/禁用用户（薄壳：serverClient.users.setStatus）。
 *
 * UI 旧入参 { userId, disabled, reason } → 契约 { id, disabled, reason }。
 * 禁用即时销毁会话与 API Key、LAST_ADMIN/SELF 保护均由 procedure 接管。
 */
export async function adminToggleUserStatus(input: unknown): Promise<ActionResult> {
  try {
    const { userId, disabled, reason, banReason, banExpiresIn } = contractInput<{
      userId: string;
      disabled: boolean;
      reason?: string;
      banReason?: string;
      banExpiresIn?: number;
    }>(input ?? {});
    const user = await serverClient.users.setStatus({
      id: userId,
      disabled,
      ...(banReason !== undefined ? { banReason } : {}),
      ...(reason !== undefined ? { reason } : {}),
      ...(banExpiresIn !== undefined ? { banExpiresIn } : {}),
    });
    return { ok: true, data: user };
  } catch (e) {
    return toActionResult(e, "操作失败");
  }
}

/** 重置用户密码入参（仅 userId；新密码由服务端生成，明文不进入参与日志） */
const ResetUserPasswordSchema = z.strictObject({
  userId: z.string().min(1).describe("用户 ID"),
});

/**
 * 管理员重置用户密码（A-17 专用写路径）。
 *
 * keep-internal：无 REST 面，无对应 procedure，保留 DAL 直调 +
 * requireAdminWithSession 现状（W13-c 不迁移）。原生 `/admin/set-user-password`
 * 已由 W1 端点白名单关闭；本 action 走 `@/data/users-admin` 的守卫化事务：
 * SELF/墓碑/LAST_ADMIN 判定 + 官方哈希 + `mustChangePassword` 置位 +
 * 会话/API Key 吊销同事务原子完成（替代旧 setUserPassword+事后吊销两步）。
 *
 * 安全设计（SEC-2 修复）：新密码由服务端生成强随机一次性密码，仅通过返回值
 * 展示一次；密码不作为 action 入参传递。审计与 password_changed 通知在 DAL
 * 提交后执行；`notified:false` 上送 UI 提示线下交付。
 *
 * @param input - userId
 * @returns 操作结果（成功时携带一次性明文密码与通知状态）
 */
export async function adminResetPassword(input: unknown): Promise<ActionResult> {
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;

  const parsed = ResetUserPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "用户 ID 无效" } };
  }

  try {
    const newPassword = generateStrongPassword();
    // better-auth 官方 scrypt 哈希（hashPassword 与 signIn 验证同一实现）。
    // 不用 auth.$context：它只能在 better-auth 端点上下文内解析，Server Action 内会抛
    // "No auth context found"（E2E 实证：重置密码 500）。
    const passwordHash = await hashPassword(newPassword);
    const hdrs = guard.headers;
    const [{ adminResetPassword: resetGuarded }, { getAuthCapabilities }, { resolveClientIp }] =
      await Promise.all([
        import("@/data/users-admin"),
        import("@/lib/auth/config"),
        import("@/lib/net/client-ip"),
      ]);
    const caps = await getAuthCapabilities();
    const result = await resetGuarded({
      targetUserId: parsed.data.userId,
      operator: { id: guard.session.user.id, name: guard.session.user.name },
      passwordHash,
      ip: resolveClientIp(hdrs),
      emailDeliveryReady: caps.emailDeliveryReady,
    });
    if (!result.ok) {
      switch (result.code) {
        case "SELF":
          return { ok: false, error: { code: "FORBIDDEN", message: "不能重置自己的密码" } };
        case "NOT_FOUND":
          return { ok: false, error: { code: "NOT_FOUND", message: "用户不存在" } };
        case "DELETED":
          return { ok: false, error: { code: "BAD_REQUEST", message: "已删除用户不可重置密码" } };
        case "LAST_ADMIN":
          return {
            ok: false,
            error: { code: "CONFLICT", message: "最后一个有效管理员的口令只能由本人变更" },
          };
      }
    }
    return {
      ok: true,
      data: {
        password: newPassword,
        notified: result.notified,
        notifiedEmail: result.notifiedEmail,
      },
    };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "重置失败" } };
  }
}

/** 管理员重置 2FA 入参 */
const ResetTwoFactorSchema = z.strictObject({
  userId: z.string().min(1).describe("用户 ID"),
});

/**
 * 管理员重置用户两步验证：删除 TOTP/恢复码、关闭标记并吊销全部会话。
 *
 * keep-internal：无 REST 面；DAL 事务 + 显式管理员审计。目标须重新登录并重绑。
 *
 * @param input - userId
 * @returns 操作结果
 */
export async function adminResetUserTwoFactor(input: unknown): Promise<ActionResult> {
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;
  const parsed = ResetTwoFactorSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "用户 ID 无效" } };
  }
  try {
    const [{ resetUserTwoFactor }, { recordAdminAudit }, { AUDIT_OPERATION }, { resolveClientIp }] =
      await Promise.all([
        import("@/data/two-factor-admin"),
        import("@/data/users-admin"),
        import("@/data/audit-logs"),
        import("@/lib/net/client-ip"),
      ]);
    const result = await resetUserTwoFactor(parsed.data.userId);
    if (!result.ok) {
      return result.code === "NOT_FOUND"
        ? { ok: false, error: { code: "NOT_FOUND", message: "用户不存在" } }
        : { ok: false, error: { code: "BAD_REQUEST", message: "已删除用户不可重置两步验证" } };
    }
    const hdrs = guard.headers;
    await recordAdminAudit(
      AUDIT_OPERATION.USER_RESET_TWO_FACTOR,
      {
        operator: { id: guard.session.user.id, name: guard.session.user.name },
        targetUserId: parsed.data.userId,
        ip: resolveClientIp(hdrs),
      },
      "管理员重置两步验证（TOTP/恢复码清除，全部会话吊销）",
    );
    return { ok: true, data: { reset: true } };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "重置失败" } };
  }
}

/** 管理员代建号入参（A-49：不含 password——一次性口令由服务端生成） */
const AdminCreateUserSchema = z.strictObject({
  email: z.email().max(255),
  name: z.string().min(1).max(100),
  role: z.string().min(1).max(100),
});

/**
 * 管理员代建用户（A-49 + A-37）。
 *
 * 一次性密码由服务端生成（SEC-2 同口径：明文不进 action 入参/日志，仅返回值
 * 展示一次）；经 `serverClient.users.create` 走官方哈希与守卫化 DAL
 * （`createUserByAdminTx`），`mustChangePassword` 默认置位 → 首登强制改密。
 * 角色目录校验与邮箱冲突 409 在 procedure 层，本层薄壳透传。
 *
 * @param input - email/name/role
 * @returns 成功携带用户详情与一次性明文密码
 */
export async function adminCreateUser(input: unknown): Promise<ActionResult> {
  const guard = await requireAdminWithSession();
  if (!guard.ok) return guard;

  const parsed = AdminCreateUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "入参无效" } };
  }

  try {
    const password = generateStrongPassword();
    const user = await serverClient.users.create({ ...parsed.data, password });
    return { ok: true, data: { user, password } };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 管理员获取后台工作台统计（组合壳：serverClient.users.dashboard + list Top5）。
 *
 * UI 组合逻辑：dashboard 契约只回统计四元组；工作台另需最近注册 Top 5，
 * 此处拼装并映射为既有 UI 形状（userCount/activeUserCount/roleCount/orgCount
 * /recentUsers，A01 契约不变）。
 */
export async function adminGetDashboardStats(): Promise<ActionResult> {
  try {
    const stats = await serverClient.users.dashboard();
    const recent = await serverClient.users.list({ page: 1, pageSize: 5 });
    return {
      ok: true,
      data: {
        userCount: stats.totalUsers,
        activeUserCount: stats.activeUsers,
        roleCount: stats.totalRoles,
        orgCount: stats.totalOrganizations,
        recentUsers: recent.items.map(
          (user: { id: string; name: string; email: string | null; createdAt: string }) => ({
            id: user.id,
            name: user.name,
            email: user.email,
            createdAt: user.createdAt,
          }),
        ),
      },
    };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员删除用户（薄壳：serverClient.users.delete）。
 *
 * 软删终态、SELF/ LAST_ADMIN 保护与审计均由 procedure 接管。
 */
export async function adminDeleteUser(userId: string): Promise<ActionResult> {
  try {
    await serverClient.users.delete({ id: userId });
    return { ok: true, data: { id: userId } };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}

/**
 * 管理员强制下线目标用户全部会话（薄壳：serverClient.users.forceLogout，#138）。
 *
 * SELF 保护与 users.force-logout 权限点由 procedure 接管；返回实际撤销条数。
 */
export async function adminForceLogoutUser(userId: string): Promise<ActionResult> {
  try {
    const { revokedCount } = await serverClient.users.forceLogout({ id: userId });
    return { ok: true, data: { revokedCount } };
  } catch (e) {
    return toActionResult(e, "强制下线失败");
  }
}

/** 批量启停入参（ids ≤50 由契约校验；全或无在 DAL 事务层） */
const BatchStatusSchema = z.strictObject({
  ids: z.array(z.string().min(1)).min(1).max(50),
  disabled: z.boolean(),
  reason: z.string().max(200).optional(),
});

/**
 * 批量启用/禁用（薄壳：serverClient.users.batchStatus，A-23 全或无）。
 *
 * SELF/墓碑/非法批次由 procedure 拒绝（403/400/404/409），错误 message
 * 经 toActionResult 透传给 UI toast（真实文案）。
 *
 * @param input - ids/disabled/reason
 */
export async function adminBatchSetStatus(input: unknown): Promise<ActionResult> {
  const parsed = BatchStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "批量参数无效" } };
  }
  try {
    const data = await serverClient.users.batchStatus(parsed.data);
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "批量操作失败");
  }
}

/** 批量改角色入参 */
const BatchRoleSchema = z.strictObject({
  ids: z.array(z.string().min(1)).min(1).max(50),
  role: z.string().min(1).max(100),
});

/**
 * 批量改角色（薄壳：serverClient.users.batchRole，A-23 全或无）。
 *
 * 角色目录白名单在任何写之前校验（非法 → 400 零变更）；LAST_ADMIN 聚合
 * 拒绝 → 409。
 *
 * @param input - ids/role
 */
export async function adminBatchRole(input: unknown): Promise<ActionResult> {
  const parsed = BatchRoleSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "批量参数无效" } };
  }
  try {
    const data = await serverClient.users.batchRole(parsed.data);
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "批量操作失败");
  }
}

/** 批量软删入参 */
const BatchDeleteSchema = z.strictObject({
  ids: z.array(z.string().min(1)).min(1).max(50),
});

/**
 * 批量软删除（薄壳：serverClient.users.batchDelete，A-23 全或无）。
 *
 * @param input - ids
 */
export async function adminBatchDelete(input: unknown): Promise<ActionResult> {
  const parsed = BatchDeleteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "批量参数无效" } };
  }
  try {
    const data = await serverClient.users.batchDelete(parsed.data);
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "批量操作失败");
  }
}
