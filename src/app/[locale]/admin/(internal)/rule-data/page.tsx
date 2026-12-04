/**
 * Admin「用户规则数据」页面（issue #110 Part 2，内部层 (internal) route group）。
 *
 * 客户端视图复用内部层 RuleDataView（统计/筛选/表格/预览/下载/删除）；
 * 权限由 admin 布局（admin 会话）+ procedure 服务端 internal:* 强校验兜底。
 */
"use client";

import { RuleDataView } from "@/extensions/internal/rule-data/admin-view";

/** Admin 用户规则数据页 */
export default function RuleDataPage() {
  return <RuleDataView />;
}
