/**
 * Admin「APP 用户」列表页（内部层 `(internal)` 路由组）。
 *
 * 视图复用 `AppAccountsView`（URL 驱动筛选 + keyset 分页）；
 * 权限由 procedure 侧 `internal:app-accounts:view` 强校验兜底。
 */
"use client";

import { AppAccountsView } from "@/extensions/internal/app-accounts/admin-view";

/** Admin APP 用户列表页 */
export default function AppAccountsPage() {
  return <AppAccountsView />;
}
