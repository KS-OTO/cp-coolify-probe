/**
 * 管理员角色管理 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/roles.ts：鉴权（authMiddleware）、
 * 权限（requirePermission）、校验（contract input schema）、保留字/锁定
 * 守卫（assertRoleMutation）、占用事务化删除与审计（auditWriteMiddleware）
 * 全部由 procedure 中间件链接管，本文件只做：
 *
 * - 入参透传 / 形状映射（UI 旧入参 (id, input) → 契约 { id, ...input }；
 *   create 空描述收敛为 ""，对齐契约必填 description）
 * - ORPCError → ActionResult 错误码映射（ROLE_NAME_RESERVED / ROLE_IN_USE
 *   统一收敛为契约 CONFLICT，语义与 REST 面一致）
 * - 追加 REST 面能力：adminListRoleUsers / adminGetPermissionTree
 */
"use server";
import { revalidatePath } from "next/cache";

import { z } from "zod";

import { serverClient } from "@/lib/api/orpc.server";
import { CONTRACT_PERMISSION_POINTS, isContractPermission } from "@/lib/auth/permission-catalog";
import { contractInput } from "@/lib/contract/input";

import { toActionResult, type ActionResult } from "./action-result";

/** 权限树保存入参：角色 ID + 契约权限点数组（未知点/重复点由本壳先校验/归一） */
const UpdateRolePermissionsSchema = z.object({
  roleId: z.string().trim().min(1),
  permissions: z
    .array(z.string())
    .max(CONTRACT_PERMISSION_POINTS.length)
    .refine((items) => items.every(isContractPermission)),
});

/** 角色分页默认值（与契约 `rolePageInputSchema` 默认一致） */
const ROLE_PAGE_SIZE = 20;
/** 角色分页上限（与契约 `rolePageInputSchema` 一致） */
const ROLE_PAGE_SIZE_MAX = 100;

/** 管理台角色分页入参 */
export interface AdminRolePageInput {
  page?: number;
  pageSize?: number;
}

/**
 * 角色分页入参归一（非法/越界值收敛到契约允许范围，不抛错）。
 *
 * @param input - 页面传入的分页参数
 * @returns 归一后的页码与页大小
 */
function normalizeRolePageInput(input: unknown): { page: number; pageSize: number } {
  const raw = (input ?? {}) as Partial<Record<keyof AdminRolePageInput, unknown>>;
  const page = Number(raw.page);
  const pageSize = Number(raw.pageSize);
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize:
      Number.isInteger(pageSize) && pageSize > 0
        ? Math.min(pageSize, ROLE_PAGE_SIZE_MAX)
        : ROLE_PAGE_SIZE,
  };
}

/**
 * 管理员获取角色分页列表（薄壳：serverClient.roles.list）。
 *
 * 鉴权/权限（roles.view）由 procedure 接管；分页与排序在服务端执行，
 * 返回当前页角色 DTO 与总数（Date → ISO 字符串、空值收敛）。
 *
 * @param input - 页码/页大小（非法值收敛契约默认）
 * @returns 操作结果（含当前页角色与总数）
 */
export async function adminListRoles(input?: unknown): Promise<ActionResult> {
  try {
    const page = await serverClient.roles.list(normalizeRolePageInput(input));
    return { ok: true, data: page };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员获取角色选项全集（薄壳：serverClient.roles.options）。
 *
 * 供筛选器与角色选择器使用（不分页）；列表页请用 `adminListRoles`。
 */
export async function adminListRoleOptions(): Promise<ActionResult> {
  try {
    const roles = await serverClient.roles.options();
    return { ok: true, data: roles };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员获取角色详情（薄壳：serverClient.roles.get）。
 *
 * NOT_FOUND（角色不存在）由 procedure 接管。
 *
 * @param id - 角色 ID
 */
export async function adminGetRole(id: string): Promise<ActionResult> {
  try {
    if (!id || typeof id !== "string") {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "无效的角色 ID" } };
    }
    const role = await serverClient.roles.get({ id });
    return { ok: true, data: role };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员新建角色（薄壳：serverClient.roles.create）。
 *
 * 形状映射：UI 空描述为 undefined → 契约 description 必填，收敛为 ""。
 * 保留字（原 ROLE_NAME_RESERVED）与重名均由 procedure 抛 CONFLICT。
 *
 * @param input - { name, description?, permissions? }（契约 roleCreateInputSchema 校验）
 */
export async function adminCreateRole(input: unknown): Promise<ActionResult> {
  try {
    const { name, description, permissions } = contractInput<{
      name: string;
      description?: string;
      permissions?: string[];
    }>(input ?? {});
    const role = await serverClient.roles.create({
      name,
      description: description ?? "",
      permissions,
    });
    return { ok: true, data: role };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 管理员编辑角色（薄壳：serverClient.roles.update）。
 *
 * 形状映射：UI 旧入参 (id, input) → 契约 { id, ...input }（未定义字段不透传，
 * 契约各字段均可选）。保留字重命名（CONFLICT）、预置角色锁定（FORBIDDEN）、
 * 权限子集过滤均由 procedure 接管。
 *
 * @param id - 角色 ID
 * @param input - { name?, description?, permissions?, enabled? }
 */
export async function adminUpdateRole(id: string, input: unknown): Promise<ActionResult> {
  try {
    if (!id || typeof id !== "string") {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "无效的角色 ID" } };
    }
    const { name, description, permissions, enabled } = contractInput<{
      name?: string;
      description?: string;
      permissions?: string[];
      enabled?: boolean;
    }>(input ?? {});
    const role = await serverClient.roles.update({
      id,
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(permissions !== undefined ? { permissions } : {}),
      ...(enabled !== undefined ? { enabled } : {}),
    });
    return { ok: true, data: role };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/**
 * 管理员删除角色（薄壳：serverClient.roles.delete）。
 *
 * 预置角色不可删（FORBIDDEN）、占用检查与删除同事务（IN_USE → CONFLICT）
 * 由 procedure 接管。
 *
 * @param id - 角色 ID
 */
export async function adminDeleteRole(id: string): Promise<ActionResult> {
  try {
    if (!id || typeof id !== "string") {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "无效的角色 ID" } };
    }
    await serverClient.roles.delete({ id });
    return { ok: true, data: { id } };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}

/**
 * 管理员获取角色下用户列表（薄壳：serverClient.roles.users，REST 面
 * GET /roles/{id}/users 对齐）。
 *
 * NOT_FOUND（角色不存在）由 procedure 接管；按创建时间排序，邮箱可为 null。
 *
 * @param id - 角色 ID
 */
export async function adminListRoleUsers(id: string): Promise<ActionResult> {
  try {
    if (!id || typeof id !== "string") {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "无效的角色 ID" } };
    }
    const users = await serverClient.roles.users({ id });
    return { ok: true, data: users };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员获取权限树（薄壳：serverClient.roles.permissions，REST 面
 * GET /roles/permissions-tree 对齐）。
 *
 * 只读能力（roles.view），供前端按 group 分组渲染。
 */
export async function adminGetPermissionTree(): Promise<ActionResult> {
  try {
    const tree = await serverClient.roles.permissions();
    return { ok: true, data: tree };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员保存角色权限（薄壳：serverClient.roles.update，仅透传 permissions）。
 *
 * - 入参先经 zod 校验：每个点必须来自 `CONTRACT_PERMISSION_POINTS`，未知点一律
 *   `VALIDATION_ERROR` + 模糊文案（不回显非法 key，防探测权限目录）
 * - 预置角色（admin/normal-user/paid-user 及 DB is_builtin 行）的权限变更由
 *   procedure 的 `assertRoleMutation` 拒绝（FORBIDDEN），本壳不重复判定
 * - 写审计由 procedure 的 auditWriteMiddleware 单点负责，不在此重复 recordAudit
 * - 写入成功后重验证详情页缓存；缓存提示失败不得反报写入失败（数据已落库）
 *
 * @param input - { roleId, permissions }（permissions 为权限点 key 数组）
 */
export async function adminUpdateRolePermissions(input: unknown): Promise<ActionResult> {
  const parsed = UpdateRolePermissionsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } };
  }

  try {
    const permissions = [...new Set(parsed.data.permissions)];
    const role = await serverClient.roles.update({ id: parsed.data.roleId, permissions });
    try {
      revalidatePath("/[locale]/admin/roles/[id]", "page");
    } catch {
      // 非请求上下文（脚本/单元测试）或缓存不可用：缓存提示失败不影响写入结果
    }
    return { ok: true, data: role };
  } catch (e) {
    return toActionResult(e, "保存失败");
  }
}
