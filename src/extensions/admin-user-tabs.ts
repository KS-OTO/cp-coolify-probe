import type { UserDetailTab } from "./contracts";
/**
 * 用户详情页扩展 tab 注册（边界层真实接线）。
 *
 * 内部仓库：注册内部层「规则数据」等 tab；
 * 开源导出面：本文件被占位替换为空注册（src/extensions/internal/placeholders/）。
 * 分层规则：全仓库仅 src/extensions/ 允许 import extensions/internal/**。
 */
import { RuleDataUserTab } from "./internal/rule-data/user-detail-tab";

/** 内部扩展注册点：导出面为空注册（占位替换） */
export const userDetailExtraTabs: UserDetailTab[] = [
  { value: "rule-data", label: "规则数据", component: RuleDataUserTab },
];
