/**
 * Roles oRPC Procedure 实现（契约 §7.2.2）。
 *
 * 模式：`impl = implement(rolesContract).$context<Context>()`（router 基座，无中间件）+ `proc = proc.use(authMiddleware).use(auditWriteMiddleware)`（叶子基座，#128）
 * 返回的 implementer 中，每个 contract procedure 键是 ProcedureImplementer，
 * 可 `.use(requirePermission(...)).handler(...)` 链式实现。
 */
import { implement } from "@orpc/server";

import { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } from "@/lib/auth/permissions";
import {
  assertRoleMutation,
  isBuiltinRole,
  isReservedRoleName,
  normalizeRoleName,
} from "@/lib/auth/role-guard";
import { jsonArray } from "@/lib/json";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { rolesContract } from "@/server/contracts/roles";
import { errorFactories } from "@/server/errors";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** 全部 28 个权限点（契约 §4.2；由可授予子集 + Admin 专属推导，避免手写漂移） */
const ALL_PERMISSION_KEYS: readonly string[] = [
  ...USER_GRANTABLE_PERMISSIONS,
  ...Object.keys(ADMIN_ONLY_PERMISSIONS),
];

/**
 * 权限树（契约 §4.2，27 项，按资源分组排序）。
 *
 * 契约输出仅含 key/label/group（permissionTreeNodeSchema 无 adminOnly 字段）；
 * Admin 专属标记（ADMIN_ONLY_PERMISSIONS）由 create/update 的权限过滤逻辑消费。
 */
const PERMISSION_TREE: ReadonlyArray<{ key: string; label: string; group: string }> = [
  { key: "dashboard.view", label: "查看工作台", group: "dashboard" },
  { key: "users.view", label: "查看用户列表", group: "users" },
  { key: "users.detail", label: "查看用户详情", group: "users" },
  { key: "users.create", label: "新建用户", group: "users" },
  { key: "users.edit", label: "编辑用户", group: "users" },
  { key: "users.status", label: "启用/禁用用户", group: "users" },
  { key: "users.delete", label: "删除用户", group: "users" },
  { key: "users.force-logout", label: "强制下线用户会话", group: "users" },
  { key: "roles.view", label: "查看角色列表", group: "roles" },
  { key: "roles.detail", label: "查看角色详情", group: "roles" },
  { key: "roles.create", label: "新建角色", group: "roles" },
  { key: "roles.edit", label: "编辑角色（含权限分配）", group: "roles" },
  { key: "roles.delete", label: "删除角色", group: "roles" },
  { key: "organizations.view", label: "查看组织", group: "organizations" },
  { key: "organizations.create", label: "新建组织", group: "organizations" },
  { key: "organizations.edit", label: "编辑组织", group: "organizations" },
  { key: "organizations.delete", label: "删除组织", group: "organizations" },
  { key: "oauth.view", label: "查看 OAuth 提供方", group: "oauth" },
  { key: "oauth.edit", label: "配置 OAuth 提供方", group: "oauth" },
  { key: "audit.view", label: "查看审计日志", group: "audit" },
  { key: "api-keys.view", label: "查看 API Key", group: "api-keys" },
  { key: "api-keys.revoke", label: "吊销 API Key", group: "api-keys" },
  { key: "system.view", label: "查看系统参数", group: "system" },
  { key: "system.edit", label: "修改系统参数", group: "system" },
  { key: "notifications.view", label: "查看消息通知", group: "notifications" },
  { key: "notifications.edit", label: "发送站内通知", group: "notifications" },
  { key: "status.view", label: "查看运行状态", group: "status" },
  { key: "content.manage", label: "内容运营管理（Banner/公告）", group: "content" },
];

/**
 * 权限校验（契约 §4.3 规则 2/3）：
 * - admin 操作者可分配全部 28 项；
 * - 其余操作者仅可分配 USER_GRANTABLE_PERMISSIONS 子集（Admin 专属点置灰，不可授予）。
 *
 * @remarks
 * 不可分配的权限点**显式拒绝**（422 VALIDATION_ERROR 并回列被拒项），不再静默丢弃：
 * 静默丢弃会让调用方以为保存成功，实际权限未生效，属审计缺陷 P2（2026-11-22）。
 */
function filterRolePermissions(
  permissions: string[] | undefined,
  operatorRole: string | undefined,
): string[] {
  if (permissions === undefined) return [];
  const allowed = new Set<string>(
    operatorRole === "admin" ? ALL_PERMISSION_KEYS : USER_GRANTABLE_PERMISSIONS,
  );
  const deduped = [...new Set(permissions)];
  const rejected = deduped.filter((permission) => !allowed.has(permission));
  if (rejected.length > 0) {
    throw new errorFactories.VALIDATION_ERROR({
      message: `包含不可分配的权限点：${rejected.join(", ")}`,
    });
  }
  return deduped;
}

/** 角色行 → 契约输出（Date → ISO 字符串；description/permissions 空值收敛） */
function toRoleOutput(role: {
  id: string;
  name: string;
  description: string | null;
  permissions: string[] | null;
  isBuiltin: boolean;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: role.id,
    name: role.name,
    description: role.description ?? "",
    permissions: role.permissions ?? [],
    isBuiltin: role.isBuiltin,
    enabled: role.enabled,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

/** 自定义角色重命名校验（保留字归一/目录归一/重名检查），返回规范化名称 */
async function resolveRoleRename(
  inputName: string,
  existingId: string,
  listRolesFn: typeof import("@/data/roles").listRoles,
): Promise<string> {
  if (isReservedRoleName(inputName)) {
    throw new errorFactories.CONFLICT({ message: "角色名已被系统保留" });
  }
  const normalizedName = normalizeRoleName(inputName);
  if (!normalizedName) {
    throw new errorFactories.BAD_REQUEST({ message: "非法角色名" });
  }
  const existingRoles = await listRolesFn();
  if (existingRoles.some((role) => role.name === normalizedName && role.id !== existingId)) {
    throw new errorFactories.CONFLICT({ message: "角色名已存在" });
  }
  return normalizedName;
}

/** 收集本次角色更新字段（权限子集过滤保留） */
function collectRoleUpdates(
  input: Record<string, unknown>,
  operatorRole: string | undefined,
  filterPermissions: (perms: string[], role: string | undefined) => string[],
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.description !== undefined) updates.description = input.description;
  if (input.permissions !== undefined) {
    updates.permissions = filterPermissions(
      jsonArray(input.permissions)?.filter((item): item is string => typeof item === "string") ??
        [],
      operatorRole,
    );
  }
  if (input.enabled !== undefined) updates.enabled = input.enabled;
  return updates;
}

/** 更新字段 → updateRole 入参（未设置字段保持 undefined） */
function toRoleUpdateInput(updates: Record<string, unknown>) {
  return {
    name: typeof updates.name === "string" ? updates.name : undefined,
    description: typeof updates.description === "string" ? updates.description : undefined,
    permissions: jsonArray(updates.permissions)?.filter(
      (item): item is string => typeof item === "string",
    ),
    enabled: typeof updates.enabled === "boolean" ? updates.enabled : undefined,
  };
}

/** Roles 契约实现基座（注入 context + 认证中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(rolesContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * Roles 契约实现（各 procedure 按权限点叠加中间件）。
 */
export const roles = impl.router({
  list: proc.list.use(requirePermission()).handler(async ({ input }) => {
    const { pageRoles } = await import("@/data/roles");
    const page = await pageRoles({ page: input.page, pageSize: input.pageSize });
    return { items: page.items.map(toRoleOutput), total: page.total };
  }),

  options: proc.options.use(requirePermission()).handler(async () => {
    const { listRoles } = await import("@/data/roles");
    const rows = await listRoles();
    return rows.map(toRoleOutput);
  }),

  get: proc.get.use(requirePermission()).handler(async ({ input }) => {
    const { getRoleById } = await import("@/data/roles");
    const role = await getRoleById(input.id);
    if (!role) {
      throw new errorFactories.NOT_FOUND({ message: "角色不存在" });
    }
    return toRoleOutput(role);
  }),

  create: proc.create.use(requirePermission()).handler(async ({ input, context }) => {
    const { createRole, listRoles } = await import("@/data/roles");
    // v2.2（契约 §4.3）：预置名保留字归一（大小写/空白变体均拒绝）→ 409 ROLE_NAME_RESERVED
    if (isReservedRoleName(input.name)) {
      throw new errorFactories.CONFLICT({ message: "系统预置角色名不可创建" });
    }
    // 目录写入白名单：trim + 拒绝控制字符（防 'admin ' 与 'admin' 双写）
    const normalizedName = normalizeRoleName(input.name);
    if (!normalizedName) {
      throw new errorFactories.BAD_REQUEST({ message: "非法角色名" });
    }
    const existingRoles = await listRoles();
    if (existingRoles.some((role) => role.name === normalizedName)) {
      throw new errorFactories.CONFLICT({ message: "角色名已存在" });
    }
    try {
      const created = await createRole({
        name: normalizedName,
        description: input.description,
        permissions: filterRolePermissions(input.permissions, context.user?.role),
      });
      return toRoleOutput(created);
    } catch (error) {
      if (error instanceof Error && error.message.includes("unique")) {
        throw new errorFactories.CONFLICT({ message: "角色名已存在" });
      }
      throw error;
    }
  }),

  update: proc.update.use(requirePermission()).handler(async ({ input, context }) => {
    const { getRoleById, listRoles, updateRole } = await import("@/data/roles");
    const existing = await getRoleById(input.id);
    if (!existing) {
      throw new errorFactories.NOT_FOUND({ message: "角色不存在" });
    }
    // v2.2：预置标记以 DB 列为准，名称兜底（防存量/脏数据行缺 is_builtin）
    const isBuiltin = existing.isBuiltin || isBuiltinRole(existing.name);

    // 收集本次请求的更新字段（预置角色仅 enabled 可改，契约 §2.2 规则 1）；
    // 权限子集过滤保留（契约 §4.3 规则 2/3：非 admin 操作者仅可授予 USER_GRANTABLE 子集）
    const updates = collectRoleUpdates(input, context.user?.role, filterRolePermissions);

    // 预置角色锁定（契约 §2.2 规则 1/2）：非 enabled 变更 / admin 禁用 → 403 BUILTIN_ROLE_LOCKED
    const lock = assertRoleMutation({
      isBuiltin,
      name: existing.name,
      updates,
      ...(input.enabled !== undefined ? { nextEnabled: input.enabled } : {}),
      action: "update",
    });
    if (lock === "BUILTIN_ROLE_LOCKED") {
      throw new errorFactories.FORBIDDEN({ message: "预置角色不可修改（仅可切换启用状态）" });
    }
    if (lock === "ROLE_NAME_RESERVED") {
      throw new errorFactories.CONFLICT({ message: "角色名已被系统保留" });
    }

    // 自定义角色重命名：保留字归一（契约 §4.5 ROLE_NAME_RESERVED）+ 目录归一 + 重名
    if (input.name !== undefined && input.name !== existing.name) {
      updates.name = await resolveRoleRename(input.name, input.id, listRoles);
    }

    if (Object.keys(updates).length === 0) {
      return toRoleOutput(existing);
    }
    const updated = await updateRole(input.id, toRoleUpdateInput(updates));
    return toRoleOutput(updated);
  }),

  delete: proc.delete.use(requirePermission()).handler(async ({ input }) => {
    const { deleteRoleGuarded, getRoleById } = await import("@/data/roles");
    const role = await getRoleById(input.id);
    if (!role) {
      throw new errorFactories.NOT_FOUND({ message: "角色不存在" });
    }
    // v2.2（契约 §2.2 规则 1）：预置角色不可删除 → 403 BUILTIN_ROLE_LOCKED
    if (role.isBuiltin || isBuiltinRole(role.name)) {
      throw new errorFactories.FORBIDDEN({ message: "预置角色不可删除" });
    }
    // OCR-B1：占用检查与删除同事务（users.role / oauth_provider_roles.mapped_role /
    // oauth_providers.default_local_role 三处引用，事务内计数 → 409 ROLE_IN_USE）
    const guarded = await deleteRoleGuarded(input.id);
    if (!guarded.ok) {
      if (guarded.code === "IN_USE") {
        throw new errorFactories.CONFLICT({ message: `角色已被使用（${guarded.detail ?? ""}）` });
      }
      throw new errorFactories.NOT_FOUND({ message: "角色不存在" });
    }
  }),

  users: proc.users.use(requirePermission()).handler(async ({ input }) => {
    const { getRoleById } = await import("@/data/roles");
    const role = await getRoleById(input.id);
    if (!role) {
      throw new errorFactories.NOT_FOUND({ message: "角色不存在" });
    }
    const [{ db }, { users }, { eq }] = await Promise.all([
      import("@/db"),
      import("@/db/schema/users"),
      import("drizzle-orm"),
    ]);
    const rows = await db
      .select({ id: users.id, name: users.name, email: users.email, role: users.role })
      .from(users)
      .where(eq(users.role, role.name))
      .orderBy(users.createdAt);
    return rows.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    }));
  }),

  permissions: proc.permissions
    .use(requirePermission())
    .handler(async () => PERMISSION_TREE.map((node) => ({ ...node }))),
});
