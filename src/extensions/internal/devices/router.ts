/**
 * 内部层设备域路由（P1-04，三端点聚合）。
 *
 * 经边界层 src/extensions/app-rest-router.ts 暴露给
 * src/app/api/v1/(internal)/[[...rest]]/route.ts（OpenAPIHandler）。
 */
export { devicesRouter } from "./procedures";
export { DEVICE_ERROR_STATUS_MAP } from "./contracts";
