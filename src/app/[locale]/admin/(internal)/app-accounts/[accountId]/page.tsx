/**
 * Admin「APP 用户详情」页（内部层 `(internal)` 路由组）。
 *
 * 路由段 `[accountId]` 交给客户端视图；权限由 procedure 侧
 * `internal:app-accounts:detail` 强校验兜底。
 */
"use client";

import { useParams } from "next/navigation";

import { AccountDetailView } from "@/extensions/internal/app-accounts/account-detail-view";

/** Admin APP 用户详情页 */
export default function AppAccountDetailPage() {
  const params = useParams<{ accountId: string }>();
  return <AccountDetailView accountId={params.accountId} />;
}
