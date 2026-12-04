/**
 * 内部层 App REST 路由（issue #110，五端点聚合）。
 *
 * 经边界层 src/extensions/app-rest-router.ts 暴露给
 * src/app/api/v1/(internal)/[[...rest]]/route.ts（OpenAPIHandler）。
 */
export { ruleDataRouter } from "./procedures";
export { RULE_DATA_ERROR_STATUS_MAP } from "./contracts";
