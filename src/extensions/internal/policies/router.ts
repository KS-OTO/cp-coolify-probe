/**
 * 内部层策略域路由（P2-01，建集 / 改名）。
 *
 * 经边界层 src/extensions/app-rest-router.ts 暴露给
 * src/app/api/v1/(internal)/[[...rest]]/route.ts（OpenAPIHandler）。
 */
export { policiesRouter } from "./procedures";
export { POLICY_ERROR_STATUS_MAP } from "./contracts";
