/**
 * api-key 权限子集：资源名、可发放全集与读路径收敛（Phase 7 统一语义）。
 *
 * 与 `api-key-server-plugin.ts` 拆分的理由：插件装配与验证器已接近单文件行数门，
 * 权限语义是纯函数 + 一个动态装载的权限点事实源，独立后可单独测试与复用。
 *
 * @remarks 权限点事实源 `@/lib/auth/permissions` 亦引 `@/db`，故用运行期动态装载，
 * 保持「认证配置模块不得静态拉 DB 链」的约束（见插件文件头 @remarks）。
 */
/** api-key 权限子集的资源名（官方 Statements 形状：`{ 资源: 动作[] }`） */
export const API_KEY_PERMISSION_RESOURCE = "cp";

/** 权限子集中的通配动作（显式全量授权；不得以「未声明子集」等价替代） */
export const API_KEY_WILDCARD_PERMISSION = "*";

/**
 * 本流可发放给 Key 的权限点全集（单一事实源）。
 *
 * = 管理域权限点 + 可授予自定义角色的权限点 + 两个本流专用点：
 * `uploads.access`（A-26 私有对象读端点校验）与 `api-keys.create`
 * （#137 API Key 自助签发；不在 `ADMIN_ONLY_PERMISSIONS` 内，故在此显式登记，
 * 普通用户角色的子集不含它 → 泄露的普通用户 Key 不能再签发新 Key）。
 * 其余新增权限点只需登记到 `src/lib/auth/permissions.ts`，本函数自动纳入。
 * @returns 去重后的权限点全集
 */
export async function listAssignablePermissionPoints(): Promise<string[]> {
  // 静态 import 会让认证配置模块拉起 `@/db` 链（auth CLI 求值即抛）；
  // 动态装载是既有模块边界约束，非运行期选择模块。
  const [{ ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS }, { API_KEY_SCOPES }] =
    await Promise.all([import("@/lib/auth/permissions"), import("@/lib/auth/permission-catalog")]);
  // 对抗审计 B 组 P1：`internal:*` 等 API Key 专属动作只登记在
  // `API_KEY_SCOPES`，此前不并入本函数 → 管理员也无法给自己的 Key 授予
  // `internal:app-accounts:view` 等点（打 `/rule-data`、`/app-accounts` 一律 403）。

  const points = new Set<string>(Object.keys(ADMIN_ONLY_PERMISSIONS));
  for (const point of USER_GRANTABLE_PERMISSIONS) points.add(point);
  for (const scope of API_KEY_SCOPES) points.add(scope);
  points.add("uploads.access");
  points.add("api-keys.create");
  return [...points];
}

/**
 * 权限点数组 → 官方 Statements 形状。
 *
 * @param points - 权限点（`资源.动作`）
 * @returns 插件可识别的 `{ cp: points }`
 */
export function toApiKeyStatements(points: readonly string[]): Record<string, string[]> {
  return { [API_KEY_PERMISSION_RESOURCE]: [...points] };
}

/**
 * 读路径二次收敛：Key 权限子集是否放行指定权限点（A-15，Phase 7 统一语义）。
 *
 * 语义（fail-closed）：
 * - `permissions` 为 `null`/缺省 = Key **未声明**子集，不得据此放行任何权限点
 *   （旧实现的「null 即跳过校验」是越权面：legacy / 改造前 Key 可借空子集绕过收敛）；
 * - 必须显式包含通配 `*`，或同一资源（`cp`）下的同名权限点；
 * - 资源或动作缺失一律拒绝。
 *
 * @param permissions - verify 返回的 Key 权限子集
 * @param permission - 需要放行的权限点（如 `users.delete`）
 * @returns 是否放行
 */
export function keyAllowsPermission(
  permissions: Record<string, string[]> | null | undefined,
  permission: string,
): boolean {
  if (!permissions) return false;
  const actions = permissions[API_KEY_PERMISSION_RESOURCE];
  if (!Array.isArray(actions)) return false;
  return actions.includes(API_KEY_WILDCARD_PERMISSION) || actions.includes(permission);
}
