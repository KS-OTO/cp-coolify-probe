/**
 * App REST 路径判定（零依赖，供挂载点与数据面共用）。
 *
 * @remarks
 * 拆出原因：Next 挂载点、数据面与两者的单测都要判定同一组路径，
 * 放在处理器组合模块会连带引入 oRPC/DB 依赖（测试被迫 mock 整条链）。
 */

/** 挂载点允许的方法（OPTIONS 显式声明，D13） */
export const APP_REST_ALLOWED_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";

/** 文档路径前缀（Scalar UI / spec）：不经 APP 客户端，版本头门禁豁免 */
export const APP_REST_DOCS_PATH_PREFIX = "/api/v1/docs";

/** 心跳路径（约束⑦ 首个迁出到数据面的端点） */
export const HEARTBEAT_PATH = "/api/v1/devices/self/heartbeat";

/**
 * 数据面承担的路径清单（`Bun.serve` 侧白名单，其余一律 404）。
 *
 * @returns 已实现迁出的路径
 */
export const DATA_PLANE_OWNED_PATHS: readonly string[] = [HEARTBEAT_PATH];

/**
 * 是否需要 `X-API-Version` 门禁（C-05：仅 `/v1/**`，`/api/v1/docs` 豁免）。
 *
 * @param pathname - 请求路径
 * @returns 非文档路径为 `true`
 */
export function requiresApiVersion(pathname: string): boolean {
  return (
    pathname !== APP_REST_DOCS_PATH_PREFIX && !pathname.startsWith(`${APP_REST_DOCS_PATH_PREFIX}/`)
  );
}

/**
 * 判断路径是否已由数据面承担（Next 侧据此 404，避免同路径双写）。
 *
 * @param pathname - 请求路径
 * @param env - 环境变量视图（`DATA_PLANE_TAKEOVER` 逗号分隔，取值 `heartbeat`）
 * @returns 已迁出为 `true`
 */
export function isDataPlaneOwned(
  pathname: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const declared = (env.DATA_PLANE_TAKEOVER ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return declared.includes("heartbeat") && pathname === HEARTBEAT_PATH;
}
