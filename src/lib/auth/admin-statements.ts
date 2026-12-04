/**
 * 官方 admin 插件权限语句常量（服务端 `admin()` 与只读权限矩阵共用）。
 *
 * @remarks
 * 语句全集逐字对齐官方 `defaultStatements`（better-auth 1.7.18
 * `plugins/admin/access/statement`）；`admin` 角色在官方 `defaultRoles.admin`
 * 基础上额外授予 `impersonate-admins`（裁决 §9.1-2，平台管理员可代登录管理员），
 * `user` 角色与官方 `defaultRoles.user` 同为空集。
 *
 * 本模块**纯常量**（无 server-only、无 better-auth 运行时依赖），供客户端
 * 只读矩阵与服务端 `createAccessControl` 共用同一事实源。
 */

/** `user` 资源语句全集（官方 defaultStatements.user 逐字） */
export const ADMIN_USER_STATEMENTS = [
  "create",
  "list",
  "set-role",
  "ban",
  "impersonate",
  "impersonate-admins",
  "delete",
  "set-password",
  "set-email",
  "set-phone",
  "get",
  "update",
] as const;

/** `session` 资源语句全集（官方 defaultStatements.session 逐字） */
export const ADMIN_SESSION_STATEMENTS = ["list", "revoke", "delete"] as const;

/** 单个角色的资源 → 语句映射 */
export interface AdminRoleStatements {
  readonly user: readonly string[];
  readonly session: readonly string[];
}

/** 内置角色权限矩阵（admin 角色含 impersonate-admins 追加项） */
export const ADMIN_DEFAULT_ROLE_STATEMENTS: Readonly<Record<string, AdminRoleStatements>> = {
  admin: {
    user: ADMIN_USER_STATEMENTS,
    session: ADMIN_SESSION_STATEMENTS,
  },
  user: {
    user: [],
    session: [],
  },
};

/** 平台普通角色（映射到官方 `user` 空权限集） */
const REGULAR_ADMIN_MATRIX_ROLES: Readonly<Record<string, true>> = {
  "normal-user": true,
  "paid-user": true,
};

/**
 * 平台角色名 → 官方语句集。
 *
 * @param role - 平台角色（admin / normal-user / paid-user / 自定义）
 * @returns 语句集；自定义角色无官方默认语句（返回 null，UI 显示「无内置语句」）
 */
export function adminStatementsForRole(role: string): AdminRoleStatements | null {
  if (role === "admin") return ADMIN_DEFAULT_ROLE_STATEMENTS.admin ?? null;
  if (REGULAR_ADMIN_MATRIX_ROLES[role]) return ADMIN_DEFAULT_ROLE_STATEMENTS.user ?? null;
  return null;
}
