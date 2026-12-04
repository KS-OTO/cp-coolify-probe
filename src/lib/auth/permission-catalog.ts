/**
 * 权限点目录（业务 RBAC 与契约 `x-permission` 的单一来源）。
 *
 * - `RBAC_PERMISSION_POINTS`：`roles.permissions` 可存储的管理域权限点。
 * - `API_KEY_SCOPES`：组织 API Key / 内部规则数据等非 RBAC 授权动作。
 * - `AUTHENTICATED_PERMISSION`：仅要求有效会话（不做 RBAC 判定）。
 *
 * 纯常量模块：不得 import DB / server-only，供契约校验脚本与运行时共用。
 */

/** 管理域权限点（admin 专属；`roles.permissions` 可存储的集合）。 */
export const RBAC_PERMISSION_POINTS = [
  "dashboard.view",
  "users.view",
  "users.detail",
  "users.create",
  "users.edit",
  "users.status",
  "users.delete",
  "users.force-logout",
  "roles.view",
  "roles.detail",
  "roles.create",
  "roles.edit",
  "roles.delete",
  "organizations.view",
  "organizations.create",
  "organizations.edit",
  "organizations.delete",
  "oauth.view",
  "oauth.edit",
  "audit.view",
  "api-keys.view",
  "api-keys.revoke",
  "system.view",
  "system.edit",
  "notifications.view",
  "notifications.edit",
  "status.view",
  "content.manage",
] as const;

/** 非 RBAC 的 API Key 授权动作（组织 API / 内部规则数据）。 */
export const API_KEY_SCOPES = [
  "organization:read",
  "internal:rule-data:read",
  "internal:rule-data:manage",
  // APP 业务域管理面（见 docs/requirements/v2.0/后台-APP业务域-页面设计.md §0.2）。
  // 当前仅 role=admin 能通过；运营/客服/只读审计为「目标态」，待 P4-01 把
  // internal:* 纳入 RBAC 后生效。
  "internal:app-accounts:view",
  "internal:app-accounts:detail",
  "internal:devices:view",
  "internal:devices:manage",
  "internal:policies:view",
  "internal:policies:manage",
  "internal:stats:view",
  "internal:stats:purge",
  "internal:feedback:view",
] as const;

/** 仅要求登录的契约权限标记。 */
export const AUTHENTICATED_PERMISSION = "authenticated" as const;

/** 全部合法契约权限值。 */
export const CONTRACT_PERMISSION_POINTS = [
  ...RBAC_PERMISSION_POINTS,
  ...API_KEY_SCOPES,
  AUTHENTICATED_PERMISSION,
] as const;

export type ContractPermission = (typeof CONTRACT_PERMISSION_POINTS)[number];

const CONTRACT_PERMISSION_SET: ReadonlySet<string> = new Set(CONTRACT_PERMISSION_POINTS);

/** 是否为合法契约权限值。 */
export function isContractPermission(value: unknown): value is ContractPermission {
  return typeof value === "string" && CONTRACT_PERMISSION_SET.has(value);
}
