/**
 * Users oRPC Procedure 实现（契约 §7.2.1 + §7.2.9）。
 *
 * 模式：`impl = implement(usersContract).$context<Context>()`（router 基座，无中间件）+ `proc = proc.use(authMiddleware).use(auditWriteMiddleware)`（叶子基座，#128）
 * 返回的 implementer 中，每个 contract procedure 键是 ProcedureImplementer，
 * 可 `.use(requirePermission(...)).handler(...)` 链式实现。
 */
import { hashPassword } from "better-auth/crypto";

import { implement } from "@orpc/server";

import type { BatchWriteResult } from "@/data/users-admin-batch";
import { contractInput } from "@/lib/contract/input";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { usersContract } from "@/server/contracts/users";
import { errorFactories } from "@/server/errors";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** 官方 admin 会话端点（admin 插件类型在工厂后丢失，局部窄化） */
type AdminSessionRow = {
  id: string;
  token: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
  expiresAt: Date;
  impersonatedBy?: string | null;
};
type AdminSessionsApi = {
  listUserSessions: (args: {
    body: { userId: string };
    headers: Headers;
  }) => Promise<{ sessions: AdminSessionRow[] }>;
  revokeUserSession: (args: {
    body: { sessionToken: string };
    headers: Headers;
  }) => Promise<unknown>;
};

/** 分页参数归一化 */
function normalizePagination(input: { page?: number; pageSize?: number }) {
  return {
    page: input.page ?? 1,
    pageSize: input.pageSize ?? 20,
  };
}

/**
 * 批量写结局 → 契约输出（A-23 全或无：拒绝即零变更，错误码与单条路径同语义——
 * LAST_ADMIN 409 / NOT_FOUND 404 / 墓碑与空批 400）。
 */
function toBatchAffected(result: BatchWriteResult): { affected: number } {
  if (result.ok) return { affected: result.affected };
  switch (result.code) {
    case "EMPTY":
      throw new errorFactories.BAD_REQUEST({ message: "批次 ID 不能为空" });
    case "NOT_FOUND":
      throw new errorFactories.NOT_FOUND({
        message: result.targetId ? `目标不存在：${result.targetId}` : "目标不存在",
      });
    case "LAST_ADMIN":
      throw new errorFactories.CONFLICT({
        message: "批次会使平台失去最后一个有效管理员，已整批回滚",
      });
    case "DELETED":
      throw new errorFactories.BAD_REQUEST({ message: "批次包含已删除（DELETED 终态）目标" });
    default:
      throw new Error("unreachable batch write code");
  }
}

/** 通过官方 admin 通道读取用户会话（令牌仅服务端可见）。 */
async function listSessionsViaAdmin(userId: string, headers: Headers) {
  const { auth } = await import("@/lib/auth");
  const adminApi = contractInput<AdminSessionsApi>(auth.api);
  const { sessions } = await adminApi.listUserSessions({ body: { userId }, headers });
  return { adminApi, sessions };
}

/** 用户详情 DTO → 契约输出（Date → ISO 字符串） */
function toUserDetailOutput(user: {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  role: string;
  banned: boolean;
  image: string | null;
  lastLoginMethod: string | null;
  mustChangePassword: boolean;
  createdAt: Date;
  updatedAt: Date;
  banReason: string | null;
  banExpires: Date | null;
  externalRole?: string | null;
  externalRoleProvider?: string | null;
  bio: string | null;
  timezone: string | null;
  locale: string | null;
  twoFactorEnabled: boolean;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    phoneNumber: user.phoneNumber,
    phoneNumberVerified: user.phoneNumberVerified,
    // v2.2：role 目录化（admin/normal-user/paid-user/自定义）——不再收敛为 admin/user 枚举
    role: user.role,
    banned: user.banned,
    image: user.image,
    lastLoginMethod: user.lastLoginMethod,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    banReason: user.banReason,
    banExpires: user.banExpires ? user.banExpires.toISOString() : null,
    externalRole: user.externalRole ?? null,
    externalRoleProvider: user.externalRoleProvider ?? null,
    bio: user.bio ?? null,
    timezone: user.timezone ?? null,
    locale: user.locale ?? null,
    twoFactorEnabled: user.twoFactorEnabled ?? false,
  };
}

/**
 * 外部角色快照查询（v2.2 §4.2：users.get 出参 externalRole/externalRoleProvider）。
 *
 * DAL getUserById 未暴露这两列，此处按用户 ID 直读（external_role_provider 归属列）。
 */
async function getExternalRoleSnapshot(userId: string): Promise<{
  externalRole: string | null;
  externalRoleProvider: string | null;
}> {
  const [{ db }, { users: usersTable }, { eq }] = await Promise.all([
    import("@/db"),
    import("@/db/schema/users"),
    import("drizzle-orm"),
  ]);
  const [row] = await db
    .select({
      externalRole: usersTable.externalRole,
      externalRoleProvider: usersTable.externalRoleProvider,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return {
    externalRole: row?.externalRole ?? null,
    externalRoleProvider: row?.externalRoleProvider ?? null,
  };
}

/** Users 契约实现基座（注入 context + 认证 + 写操作审计中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(usersContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * 非 admin 不得停用/启用 admin 账号（对抗审计 B 组 P0 提权防护）。
 *
 * 抽成独立函数而非内联：`setStatus` 主流程已顶到 oxlint `complexity ≤ 10`
 * 上限，内联判断会把 handler 推到 12。
 *
 * @param actorRole - 调用者角色（缺省视为非 admin）
 * @param targetRole - 目标账号角色
 */
function assertMayOperateAdminTarget(actorRole: string | undefined, targetRole: string): void {
  if (targetRole === "admin" && actorRole !== "admin") {
    throw new errorFactories.FORBIDDEN({ message: "权限不足" });
  }
}

/**
 * Users 契约实现（各 procedure 按权限点叠加中间件）。
 */
export const users = impl.router({
  list: proc.list.use(requirePermission()).handler(async ({ input }) => {
    const { listUsers } = await import("@/data/users");
    const { page, pageSize } = normalizePagination(input);
    const result = await listUsers({
      page,
      pageSize,
      search: input.keyword,
      role: input.role,
      banned: input.banned,
      loginMethod: input.loginMethod,
      phoneBound: input.phoneBound,
      phoneVerified: input.phoneVerified,
      emailVerified: input.emailVerified,
      kind: input.kind,
      devices: input.devices,
      policy: input.policy,
      consent: input.consent,
      lastAuthFrom: input.lastAuthFrom ? new Date(input.lastAuthFrom) : undefined,
      lastAuthTo: input.lastAuthTo ? new Date(input.lastAuthTo) : undefined,
      createdFrom: input.createdFrom ? new Date(input.createdFrom) : undefined,
      createdTo: input.createdTo ? new Date(input.createdTo) : undefined,
      sortBy: undefined,
      sortDirection: undefined,
    });
    return {
      items: result.items.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        lastAuthAt: item.lastAuthAt ? item.lastAuthAt.toISOString() : null,
        policyStatus:
          item.policyStatus === "active" || item.policyStatus === "archived"
            ? item.policyStatus
            : null,
      })),
      total: result.total,
      page,
      pageSize,
    };
  }),

  get: proc.get.use(requirePermission()).handler(async ({ input }) => {
    const { getUserById } = await import("@/data/users");
    const user = await getUserById(input.id);
    if (!user) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    // v2.2 §4.2：externalRole/externalRoleProvider（DAL 未回传，此处直读两列）
    const snapshot = await getExternalRoleSnapshot(input.id);
    return toUserDetailOutput({ ...user, ...snapshot });
  }),

  create: proc.create.use(requirePermission()).handler(async ({ input }) => {
    const [{ getUserById }, { getRoleByName }] = await Promise.all([
      import("@/data/users"),
      import("@/data/roles"),
    ]);
    // v2.2：users.role 写入白名单（目录精确匹配，契约 §5）——默认 'normal-user' 亦须存在
    if (!(await getRoleByName(input.role))) {
      throw new errorFactories.BAD_REQUEST({ message: "角色不存在于角色目录" });
    }
    // better-auth 官方 scrypt 哈希（hashPassword 与 signIn 验证同一实现）。
    // 不用 auth.$context：oRPC 不在 better-auth 端点上下文内（E2E 实证会抛
    // "No auth context found"）；建户仍走 DAL 事务（原生端点被 A-17 白名单禁用）。
    const [passwordHash, { createUserByAdminTx }] = await Promise.all([
      hashPassword(input.password),
      import("@/data/users-admin"),
    ]);
    let created: { id: string };
    try {
      created = await createUserByAdminTx({
        email: input.email,
        name: input.name,
        role: input.role,
        passwordHash,
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes("unique")) {
        throw new errorFactories.CONFLICT({ message: "邮箱已被占用" });
      }
      throw error;
    }
    const user = await getUserById(created.id);
    if (!user) {
      throw new errorFactories.NOT_FOUND({ message: "用户创建失败" });
    }
    return toUserDetailOutput(user);
  }),

  update: proc.update.use(requirePermission()).handler(async ({ input, context }) => {
    const [{ getUserById, updateUserName }, { updateUserRoleGuarded }] = await Promise.all([
      import("@/data/users"),
      import("@/data/users-admin"),
    ]);
    // 提权防护（P0-1）：改 role 必须 admin；user 持 users.edit 也不可改角色
    if (input.role) {
      if (context.user?.role !== "admin") {
        throw new errorFactories.FORBIDDEN({ message: "权限不足" });
      }
      // SELF 保护（§4.3 规则 5）：不能修改自己的角色
      if (context.user.id === input.id) {
        throw new errorFactories.FORBIDDEN({ message: "不能修改自己的角色" });
      }
      // v2.2：role 值目录白名单（getRoleByName 精确匹配，非法 → 400）
      const { getRoleByName } = await import("@/data/roles");
      if (!(await getRoleByName(input.role))) {
        throw new errorFactories.BAD_REQUEST({ message: "角色不存在于角色目录" });
      }
      // OCR-H5：LAST_ADMIN 事务内判定（FOR UPDATE），与 SA 通道一致；最后 admin → 409
      const guarded = await updateUserRoleGuarded(input.id, input.role);
      if (!guarded.ok) {
        if (guarded.code === "LAST_ADMIN") {
          throw new errorFactories.CONFLICT({ message: "不能降权最后一个管理员" });
        }
        throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
      }
    }
    if (input.name) {
      await updateUserName(input.id, input.name);
    }
    const user = await getUserById(input.id);
    if (!user) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    return toUserDetailOutput(user);
  }),

  setStatus: proc.setStatus.use(requirePermission()).handler(async ({ input, context }) => {
    const [{ getUserById }, { setUserBannedTx }] = await Promise.all([
      import("@/data/users"),
      import("@/data/users-admin"),
    ]);
    // 提权防护（对抗审计 B 组 P0）：非 admin 不得停用/启用 admin 账号，
    // 否则持 users.edit 的运营角色可把管理员踢出登录。
    const target = await getUserById(input.id);
    if (!target) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    assertMayOperateAdminTarget(context.user?.role, target.role);
    // SELF 保护（§4.3 规则 5）：不能禁用自己
    if (context.user?.id === input.id) {
      throw new errorFactories.FORBIDDEN({ message: "不能操作自己的账号" });
    }
    // Phase 3：banReason 为官方口径，reason 为历史别名；banExpiresIn（秒）缺省永久
    const applied = await setUserBannedTx(
      input.id,
      input.disabled,
      input.banReason ?? input.reason,
      input.banExpiresIn,
    );
    // DELETED 终态拒绝启用（§6.1 / F10）：墓碑不可变；LAST_ADMIN 禁用拒绝（OCR-M1）
    if (!applied.ok) {
      const existing = await getUserById(input.id);
      if (!existing) {
        throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
      }
      if (applied.code === "LAST_ADMIN") {
        throw new errorFactories.CONFLICT({ message: "不能禁用最后一个管理员" });
      }
      throw new errorFactories.FORBIDDEN({ message: "已删除用户不可恢复" });
    }
    const user = await getUserById(input.id);
    if (!user) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    return toUserDetailOutput(user);
  }),

  delete: proc.delete.use(requirePermission()).handler(async ({ input, context }) => {
    const { deleteUserGuarded } = await import("@/data/users-admin");
    // SELF 保护（§4.3 规则 5）：不能删除自己
    if (context.user?.id === input.id) {
      throw new errorFactories.FORBIDDEN({ message: "不能删除自己的账号" });
    }
    // 事务内 LAST_ADMIN 判定 + 软删（P2-3 TOCTOU 修复）：目标不存在 → 404；
    // 最后 admin → 409 CONFLICT（契约 §2.2 规则 5 / §4.5）
    const result = await deleteUserGuarded(input.id);
    if (!result.ok) {
      if (result.code === "LAST_ADMIN") {
        throw new errorFactories.CONFLICT({ message: "不能删除最后一个管理员" });
      }
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
  }),

  dashboard: proc.dashboard.use(requirePermission()).handler(async () => {
    const { getUserDashboardStats } = await import("@/data/users");
    return getUserDashboardStats();
  }),

  forceLogout: proc.forceLogout.use(requirePermission()).handler(async ({ input }) => {
    const { forceLogoutUser } = await import("@/data/profile");
    const revokedCount = await forceLogoutUser(input.id);
    return { revokedCount };
  }),

  sessions: proc.sessions.use(requirePermission()).handler(async ({ input, context }) => {
    // Phase 3：官方 admin 通道（server-only，端点白名单档①）——返回代登录标记
    // 与 IP，且不再直读写库（会话输出字段过滤、插件扩展字段由官方维护）。
    const { sessions } = await listSessionsViaAdmin(input.id, context.headers);
    return sessions.map((session) => ({
      id: session.id,
      ipAddress: session.ipAddress ?? null,
      userAgent: session.userAgent ?? null,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      impersonatedBy: session.impersonatedBy ?? null,
    }));
  }),

  revokeSession: proc.revokeSession.use(requirePermission()).handler(async ({ input, context }) => {
    // 官方 revoke 端点要求会话**令牌**；令牌仅存在于服务端列表结果中，
    // 客户端只持有会话 ID（避免把 bearer 类凭据下发到浏览器）。
    const { adminApi, sessions } = await listSessionsViaAdmin(input.id, context.headers);
    const target = sessions.find((session) => session.id === input.sessionId);
    if (!target) {
      throw new errorFactories.NOT_FOUND({ message: "会话不存在或不属于该用户" });
    }
    await adminApi.revokeUserSession({
      body: { sessionToken: target.token },
      headers: context.headers,
    });
  }),

  batchStatus: proc.batchStatus.use(requirePermission()).handler(async ({ input, context }) => {
    const { batchSetUsersBannedTx } = await import("@/data/users-admin-batch");
    // SELF 保护（§4.3 规则 5）：批次中不能包含自己
    if (context.user && input.ids.includes(context.user.id)) {
      throw new errorFactories.FORBIDDEN({ message: "批次不能包含自己的账号" });
    }
    // A-23：全或无事务（单事务锁全部目标行，任一判定失败零变更），与单条路径
    // 共用同一组守卫原语；LAST_ADMIN 聚合判定 → 409
    return toBatchAffected(await batchSetUsersBannedTx(input.ids, input.disabled, input.reason));
  }),

  batchRole: proc.batchRole.use(requirePermission()).handler(async ({ input, context }) => {
    // 提权防护（对抗审计 B 组 P0）：批量改角色与单条 update.role 共用同一
    // 不变量 —— 只有 admin 能改动角色，否则持 users.edit 的角色可自我提权。
    if (context.user?.role !== "admin") {
      throw new errorFactories.FORBIDDEN({ message: "权限不足" });
    }
    // SELF 保护（§4.3 规则 5）：批次中不能包含自己
    if (context.user && input.ids.includes(context.user.id)) {
      throw new errorFactories.FORBIDDEN({ message: "批次不能包含自己的账号" });
    }
    // v2.2 目录白名单在任何写之前校验（A-23：与单条 update.role 同一不变量
    // 源）；契约 role 已放宽为 string，非法角色 → 400 零变更
    const { getRoleByName } = await import("@/data/roles");
    if (!(await getRoleByName(input.role))) {
      throw new errorFactories.BAD_REQUEST({ message: "角色不存在于角色目录" });
    }
    const { batchUpdateUserRolesTx } = await import("@/data/users-admin-batch");
    return toBatchAffected(await batchUpdateUserRolesTx(input.ids, input.role));
  }),

  batchDelete: proc.batchDelete.use(requirePermission()).handler(async ({ input, context }) => {
    const { batchDeleteUsersTx } = await import("@/data/users-admin-batch");
    // SELF 保护（§4.3 规则 5）：批次中不能包含自己
    if (context.user && input.ids.includes(context.user.id)) {
      throw new errorFactories.FORBIDDEN({ message: "批次不能包含自己的账号" });
    }
    return toBatchAffected(await batchDeleteUsersTx(input.ids));
  }),
});
