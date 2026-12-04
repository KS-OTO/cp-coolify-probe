/**
 * Admin「防护配置详情」页（内部层 `(internal)` 路由组）。
 *
 * 路由段 `[policyId]` 交给客户端视图；权限由 procedure 侧
 * `internal:policies:view` 强校验兜底。
 */
"use client";

import { useParams } from "next/navigation";

import { PolicyDetailView } from "@/extensions/internal/policies/policy-detail-view";

/** Admin 防护配置详情页 */
export default function PolicyDetailPage() {
  const params = useParams<{ policyId: string }>();
  return <PolicyDetailView policyId={params.policyId} />;
}
