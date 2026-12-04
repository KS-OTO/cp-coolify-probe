/**
 * App REST oRPC 路由（边界层真实接线）。
 *
 * 内部仓库：导出内部层「规则数据」App 五端点 +「设备」六端点 +「策略」两端点 +
 * 「条目」四端点 +「网络策略」两端点 router；
 * 开源导出面：本文件被占位替换为空路由表。
 * 挂载点：src/app/api/v1/(internal)/[[...rest]]/route.ts（OpenAPIHandler）。
 */
import { DEVICE_ERROR_STATUS_MAP, devicesRouter } from "./internal/devices/router";
import { DIAGNOSTICS_ERROR_STATUS_MAP, diagnosticsRouter } from "./internal/diagnostics/router";
import { ENTRY_ERROR_STATUS_MAP, entriesRouter } from "./internal/entries/router";
import { FEEDBACK_ERROR_STATUS_MAP, feedbackRouter } from "./internal/feedback/router";
import { NETWORK_ERROR_STATUS_MAP, networkRouter } from "./internal/network/router";
import {
  NOTIFICATION_ERROR_STATUS_MAP,
  notificationsRouter,
} from "./internal/notifications/router";
import { POLICY_ERROR_STATUS_MAP, policiesRouter } from "./internal/policies/router";
import { RULE_DATA_ERROR_STATUS_MAP, ruleDataRouter } from "./internal/rule-data/router";
import { STATS_ERROR_STATUS_MAP, statsRouter } from "./internal/stats/router";

/** 内部层 App REST oRPC 路由（导出面为空对象 → OpenAPIHandler 404） */
export const internalAppRouter = {
  devices: devicesRouter,
  diagnostics: diagnosticsRouter,
  entries: entriesRouter,
  feedback: feedbackRouter,
  network: networkRouter,
  notifications: notificationsRouter,
  policies: policiesRouter,
  ruleData: ruleDataRouter,
  stats: statsRouter,
};

/** 域错误码 → HTTP 状态映射（挂载点合并进 errorStatusMap） */
export {
  DEVICE_ERROR_STATUS_MAP,
  DIAGNOSTICS_ERROR_STATUS_MAP,
  FEEDBACK_ERROR_STATUS_MAP,
  ENTRY_ERROR_STATUS_MAP,
  NETWORK_ERROR_STATUS_MAP,
  NOTIFICATION_ERROR_STATUS_MAP,
  POLICY_ERROR_STATUS_MAP,
  RULE_DATA_ERROR_STATUS_MAP,
  STATS_ERROR_STATUS_MAP,
};
