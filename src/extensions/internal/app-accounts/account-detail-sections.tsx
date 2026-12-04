/**
 * A13「APP 用户详情」展示层（纯展示，无数据请求、无路由副作用）。
 *
 * 容器 `account-detail-view.tsx` 负责取数与写动作，本文件只把已取到的数据
 * 渲染成五个 tab：概览 / 防护配置 / 设备成员 / 通知与反馈 / v1 遗留。
 */
"use client";

import Link from "next/link";

import { getLocalizedUrl, type Locale } from "intlayer";
import { ArrowRight, Copy, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * 字典/契约类型与共用零件均来自 `account-detail-primitives.tsx`，
 * 本文件只保留身份卡与概览/防护配置/设备成员三块。
 */
import {
  Field,
  Metric,
  stamp,
  text,
  type AccountDetail,
  type DetailContent,
  type Formatter,
} from "./account-detail-primitives";

export type {
  AccountActivity,
  AccountConsent,
  AccountDetail,
  AccountDevice,
  AccountRuleFile,
  Copy,
  DetailContent,
  DetailTab,
  Formatter,
} from "./account-detail-primitives";

/** 身份卡：账号主键与身份源字段（不含完整 sub / 明文邮箱） */
export function IdentityCard({
  account,
  legacyUserId,
  locale,
  content,
  format,
  onCopy,
}: {
  account: AccountDetail["account"];
  legacyUserId: string | null;
  locale: Locale;
  content: DetailContent;
  format: Formatter;
  onCopy: (value: string) => void;
}): React.ReactNode {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={text(content.fAccountId)}>
          <span className="inline-flex items-center gap-1 font-mono text-xs">
            {account.accountId}
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              aria-label={text(content.copy)}
              onClick={() => onCopy(account.accountId)}
            >
              <Copy className="size-3" aria-hidden="true" />
            </button>
          </span>
        </Field>
        <Field label={text(content.fDisplayName)}>
          {account.displayName ?? (
            <span className="text-muted-foreground">{text(content.unnamed)}</span>
          )}
        </Field>
        <Field label={text(content.fEmail)}>{account.emailMasked}</Field>
        <Field label={text(content.fLegacyUser)}>
          <div className="space-y-0.5">
            {legacyUserId ? (
              <Link
                href={getLocalizedUrl(`/admin/users/${legacyUserId}`, locale)}
                className="font-mono text-xs text-primary hover:underline"
              >
                {legacyUserId}
              </Link>
            ) : (
              <span className="text-muted-foreground">{text(content.noStaffLink)}</span>
            )}
            {account.casdoorSubSuffix ? (
              <p className="font-mono text-xs text-muted-foreground">
                {text(content.subSuffixHint)} {account.casdoorSubSuffix}
              </p>
            ) : null}
          </div>
        </Field>
        <Field label={text(content.fIdp)}>{account.idpIssuer}</Field>
        <Field label={text(content.fLocale)}>{account.locale ?? "—"}</Field>
        <Field label={text(content.fTimezone)}>{account.timezone ?? "—"}</Field>
        <Field label={text(content.fLastAuth)}>
          {stamp(account.lastAuthAt, format, text(content.neverAuthed))}
        </Field>
        <Field label={text(content.fCreatedAt)}>{stamp(account.createdAt, format, "—")}</Field>
        <Field label={text(content.fUpdatedAt)}>{stamp(account.updatedAt, format, "—")}</Field>
      </div>
    </section>
  );
}

/** 概览 tab */
// oxlint-disable-next-line max-lines-per-function -- JSX 组合体：身份卡 + 四指标 + 策略摘要 + 额度占位共用一个 detail，拆分会重复解构
export function OverviewTab({
  detail,
  content,
  format,
  onOpenPolicy,
  onGoDevices,
}: {
  detail: AccountDetail;
  content: DetailContent;
  format: Formatter;
  onOpenPolicy: (policyId: string) => void;
  onGoDevices: () => void;
}): React.ReactNode {
  const { policy, devices, consent, counts } = detail;
  const policyHint = policy
    ? `r${String(policy.policyRevision)} · e${String(policy.entriesRevision)} · n${String(policy.networkPolicyRevision)}`
    : text(content.policyNone);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label={text(content.mDevices)}
          value={`${String(devices.active)} / ${String(devices.total)}`}
          hint={text(content.mDevicesHint)}
          tone={devices.total === 0 ? "muted" : "default"}
        />
        <Metric
          label={text(content.mConsent)}
          value={`${String(consent.granted)} · ${String(consent.revoked)}`}
          hint={text(content.mConsentHint)}
        />
        <Metric
          label={text(content.mPolicy)}
          value={policy ? policy.name : "—"}
          hint={policyHint}
          tone={policy ? "default" : "muted"}
        />
        <Metric
          label={text(content.mActivity)}
          value={`${String(counts.notificationUnread)} / ${String(counts.feedbackOpen)}`}
          hint={`${text(content.mActivityHint)} · ${text(content.mDiagnostics)} ${String(counts.diagnostics)}`}
          tone={counts.feedbackOpen > 0 ? "warning" : "default"}
        />
      </div>

      <div className="rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">{text(content.policySectionTitle)}</span>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onGoDevices}>
              {text(content.goDevices)}
            </Button>
            {policy ? (
              <Button size="sm" onClick={() => onOpenPolicy(policy.policyId)}>
                {text(content.openPolicy)}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {policy
            ? `${policy.policyId} · ${policy.status === "active" ? text(content.policyActive) : text(content.policyArchived)} · ${stamp(policy.updatedAt, format, "—")}`
            : text(content.policyNoneHint)}
        </p>
      </div>
    </div>
  );
}

/** 防护配置 tab：摘要 + 入口（条目/网络策略/回执在 A14 详情页） */
export function PolicyTab({
  policy,
  content,
  format,
  onOpenPolicy,
}: {
  policy: AccountDetail["policy"];
  content: DetailContent;
  format: Formatter;
  onOpenPolicy: (policyId: string) => void;
}): React.ReactNode {
  if (!policy) {
    return <p className="text-sm text-muted-foreground">{text(content.policyNoneHint)}</p>;
  }
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">{policy.name}</p>
            <p className="font-mono text-xs text-muted-foreground">{policy.policyId}</p>
          </div>
          <Badge variant={policy.status === "active" ? "default" : "secondary"}>
            {policy.status === "active" ? text(content.policyActive) : text(content.policyArchived)}
          </Badge>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label={text(content.fPolicyRevision)}>{String(policy.policyRevision)}</Field>
          <Field label={text(content.fEntriesRevision)}>{String(policy.entriesRevision)}</Field>
          <Field label={text(content.fNetworkRevision)}>
            {String(policy.networkPolicyRevision)}
          </Field>
          <Field label={text(content.fMergeSpec)}>{policy.mergeSpecVersion}</Field>
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          {text(content.fUpdatedAt)}: {stamp(policy.updatedAt, format, "—")}
        </p>
      </div>
      <Button variant="outline" onClick={() => onOpenPolicy(policy.policyId)}>
        {text(content.openPolicy)}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

export { ActivityTab, LegacyTab, QuotaPlaceholder } from "./account-detail-activity";
export { DevicesTab } from "./account-detail-devices";
export { useAccountDevices } from "./account-detail-devices";
