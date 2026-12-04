/**
 * 通用写审计的专用路径白名单（防双写）。
 *
 * 匹配对象是 oRPC **路由键链**（router key path），不是 OpenAPI REST 路径：
 * - `["profile","update"]`（PATCH /profile）：better-auth `user.update.after`
 *   写 `user.update`（1 条）；
 * - `["profile","changePassword"]`（POST /profile/change-password）：
 *   `account.update.before` 写 `user.change-password`；
 * - `["organizations", …]` 整棵子树：官方 `organizationHooks` 覆盖
 *   organization/member/invitation 的增删改（含接受邀请）。
 *
 * 兼容中间件 path 被折叠为资源键的情况：再以契约 OpenAPI 路径兜底。
 */
import { procedureOpenApiPath } from "./procedure-method";

const DEDICATED_AUDIT_PATH_PREFIXES: ReadonlyArray<readonly string[]> = [
  ["profile", "update"],
  ["profile", "changePassword"],
  ["organizations"],
];

/** 路径是否命中专用审计白名单（前缀逐段等值匹配 + OpenAPI 路径兜底）。 */
export function hasDedicatedAudit(path: readonly string[], procedure: unknown): boolean {
  const prefixHit = DEDICATED_AUDIT_PATH_PREFIXES.some(
    (prefix) => prefix.length <= path.length && prefix.every((segment, i) => path[i] === segment),
  );
  if (prefixHit) return true;
  const openApiPath = procedureOpenApiPath(procedure);
  return openApiPath === "/profile" || openApiPath === "/profile/change-password";
}
