/**
 * 内部层统计域路由（P3-01 上行/上传 + P3-02 查询/删桶）。
 *
 * 经边界层 src/extensions/app-rest-router.ts 暴露给
 * src/app/api/v1/(internal)/[[...rest]]/route.ts 与数据面监听器（共用组合）。
 */
import { statsProcedures } from "./procedures";
import { statsPurgeProcedures } from "./purge-procedures";
import { statsQueryProcedures } from "./query-procedures";

/** 统计域路由（四端点） */
export const statsRouter = {
  ...statsProcedures,
  ...statsQueryProcedures,
  ...statsPurgeProcedures,
};

export { STATS_ERROR_STATUS_MAP } from "./contracts";
