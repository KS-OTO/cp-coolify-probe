/**
 * 内部层 Admin oRPC 路由（边界层真实接线）。
 *
 * 内部仓库：merge 内部层「规则数据」「APP 账号」「防护配置」「设备处置」Admin procedures；
 * 开源导出面：本文件被占位替换为空路由表。
 * 挂载点：src/server/router.ts（根路由 spread）。
 */
import { appAccountsAdminRouter } from "./internal/app-accounts/admin-router";
import { devicesAdminRouter } from "./internal/devices/admin-router";
import { policiesAdminRouter } from "./internal/policies/admin-router";
import { ruleDataAdminRouter } from "./internal/rule-data/admin-router";

/** 内部层 Admin oRPC 路由（导出面为空对象 → 无 procedure） */
export const internalAdminRouter = {
  ruleDataAdmin: ruleDataAdminRouter,
  appAccountsAdmin: appAccountsAdminRouter,
  policiesAdmin: policiesAdminRouter,
  devicesAdmin: devicesAdminRouter,
};
