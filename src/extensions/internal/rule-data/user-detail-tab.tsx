/**
 * 用户详情页「规则数据」tab 面板（issue #110 US-M5，内部层客户端组件）。
 *
 * 单用户过滤版 Admin 视图（复用 RuleDataView，userId 过滤由服务端强校验）。
 */
"use client";

import { RuleDataView } from "./admin-view";

/** 用户详情页规则数据面板 */
export function RuleDataUserTab({ userId }: { userId: string }) {
  return <RuleDataView userId={userId} />;
}
