/**
 * 网络策略域路由出口（对外只暴露 router 与错误映射表）。
 */
export { networkProcedures as networkRouter } from "./procedures";
export { NETWORK_ERROR_STATUS_MAP } from "./contracts";
