"use client";

import Link from "next/link";

import { getLocalizedUrl, type Locale } from "intlayer";
/**
 * A12「APP 用户」列表的展示零件：页头、列定义与单元格文案。
 *
 * 从 `admin-view.tsx` 抽出以满足单文件 ≤500 行；数据与状态仍由容器持有。
 */
import { Copy, Users } from "lucide-react";

import type { ListColumn } from "@/components/admin/list-layout";
import { AdminPageHeader, RowActions } from "@/components/admin/list-layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { cn } from "@/lib/utils";

import type { AppAccountRow } from "./admin-view";
import type adminViewDictionary from "./admin-view.content";

/** 字典结构：键集合由 `admin-view.content.ts` 决定，值一律带 `.value` */
export type AdminViewContent = {
  [K in keyof typeof adminViewDictionary.content]: { value: string };
};

/** 表单格式化器（`useAppFormatter()` 的返回值） */
export type AdminViewFormatter = ReturnType<typeof useAppFormatter>;

/** IdP host（契约给完整 issuer，列表只展示 host） */
export function issuerHost(issuer: string | null): string | null {
  if (!issuer) return null;
  try {
    return new URL(issuer).host || null;
  } catch {
    return issuer;
  }
}

/** 设备/同意聚合文案 */
export function consentLabel(
  row: AppAccountRow,
  granted: string,
  revoked: string,
  none: string,
): string {
  if (row.grantedConsents === 0 && row.revokedConsents === 0) return none;
  return `${granted} ${row.grantedConsents} · ${revoked} ${row.revokedConsents}`;
}

/** 最近认证：<7 天相对时间，否则绝对时间；空 → 从未认证 */
export function lastAuthLabel(
  value: string | null,
  never: string,
  format: AdminViewFormatter,
): { text: string; title?: string } {
  if (!value) return { text: never };
  const at = new Date(value);
  const diffMs = Date.now() - at.getTime();
  const absolute = format.formatDate(at, { dateStyle: "medium", timeStyle: "short" });
  if (diffMs >= 0 && diffMs < 7 * 24 * 60 * 60 * 1000) {
    return { text: format.formatRelativeTime(at), title: absolute };
  }
  return { text: absolute };
}

/** 页头：标题 + 互斥说明 + 「去用户管理」 */
export function Header({
  content,
  locale,
}: {
  content: AdminViewContent;
  locale: Locale;
}): React.ReactNode {
  return (
    <AdminPageHeader
      title={content.title.value}
      description={content.description.value}
      action={
        <Button variant="outline" asChild>
          <Link href={getLocalizedUrl("/admin/users", locale)}>
            <Users className="size-4" aria-hidden="true" />
            {content.goToStaffUsers.value}
          </Link>
        </Button>
      }
    />
  );
}

/** 身份列：账号（可复制）、展示名、脱敏邮箱。 */
function identityColumns({
  content,
}: {
  content: AdminViewContent;
}): Array<ListColumn<AppAccountRow>> {
  return [
    {
      key: "accountId",
      header: content.colAccountId.value,
      cellClassName: "font-mono text-xs",
      render: (row) => (
        <button
          type="button"
          className="inline-flex items-center gap-1 hover:underline"
          title={content.copy.value}
          onClick={(event) => {
            event.stopPropagation();
            void navigator.clipboard?.writeText(row.accountId);
          }}
        >
          {row.accountId}
          <Copy className="size-3 text-muted-foreground" aria-hidden="true" />
        </button>
      ),
    },
    {
      key: "displayName",
      header: content.colDisplayName.value,
      render: (row) =>
        row.displayName ?? <span className="text-muted-foreground">{content.unnamed.value}</span>,
    },
    { key: "email", header: content.colEmail.value, render: (row) => row.emailMasked },
  ];
}

/** 状态列：设备计数、策略集、统计同意、身份源。 */
function stateColumns({
  content,
}: {
  content: AdminViewContent;
}): Array<ListColumn<AppAccountRow>> {
  return [
    {
      key: "devices",
      header: content.colDevices.value,
      render: (row) => (
        <span className={cn(row.activeDevices === 0 && "text-muted-foreground")}>
          {row.activeDevices} / {row.totalDevices}
        </span>
      ),
    },
    {
      key: "policy",
      header: content.colPolicy.value,
      render: (row) => {
        if (row.policyId === null || row.policyStatus === null) {
          return <span className="text-muted-foreground">{content.policyNone.value}</span>;
        }
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <span>{row.policyName ?? row.policyId}</span>
            <Badge variant={row.policyStatus === "active" ? "default" : "secondary"}>
              {row.policyStatus === "active"
                ? content.policyActive.value
                : content.policyArchived.value}
            </Badge>
          </div>
        );
      },
    },
    {
      key: "consent",
      header: content.colConsent.value,
      render: (row) => {
        const none = row.grantedConsents === 0 && row.revokedConsents === 0;
        return (
          <span className={cn(none && "text-muted-foreground")}>
            {consentLabel(
              row,
              content.consentSummaryGranted.value,
              content.consentSummaryRevoked.value,
              content.notDeclared.value,
            )}
          </span>
        );
      },
    },
    { key: "idp", header: content.colIdp.value, render: (row) => issuerHost(row.idpIssuer) ?? "—" },
  ];
}

/** 活动列：最后认证、建档时间、行操作。 */
function activityColumns({
  content,
  format,
  locale,
}: {
  content: AdminViewContent;
  format: AdminViewFormatter;
  locale: Locale;
}): Array<ListColumn<AppAccountRow>> {
  return [
    {
      key: "lastAuthAt",
      header: content.colLastAuth.value,
      sortable: true,
      render: (row) => {
        const label = lastAuthLabel(row.lastAuthAt, content.neverAuthed.value, format);
        return (
          <span title={label.title} className={cn(!row.lastAuthAt && "text-muted-foreground")}>
            {label.text}
          </span>
        );
      },
    },
    {
      key: "createdAt",
      header: content.colCreatedAt.value,
      sortable: true,
      render: (row) =>
        format.formatDate(new Date(row.createdAt), { dateStyle: "medium", timeStyle: "short" }),
    },
    {
      key: "actions",
      header: content.colActions.value,
      align: "right",
      render: (row) => (
        <RowActions
          actions={[
            {
              key: "view",
              label: content.actionView.value,
              href: getLocalizedUrl(`/admin/app-accounts/${row.accountId}`, locale),
            },
          ]}
        />
      ),
    },
  ];
}

/** 列定义：身份 / 状态 / 活动三组拼装（账号、展示名、邮箱、设备、策略、同意、身份源、认证、建档、操作） */
export function buildColumns({
  content,
  format,
  locale,
}: {
  content: AdminViewContent;
  format: AdminViewFormatter;
  locale: Locale;
}): Array<ListColumn<AppAccountRow>> {
  return [
    ...identityColumns({ content }),
    ...stateColumns({ content }),
    ...activityColumns({ content, format, locale }),
  ];
}

/** 列表筛选条需要的最小字段集（与 `readFilters` 的返回值结构兼容） */
export type AccountFilterValues = {
  consent: string;
  policy: string;
  from: string;
  to: string;
};

/**
 * A12 筛选控件（同意状态 / 策略状态 / 起止日期）。
 *
 * @param props.filters - 当前筛选值（来自 URL）
 * @param props.content - 字典
 * @param props.onFilterChange - 写回 URL（值 `null` 表示清空该键）
 */
export function AccountFilters(props: {
  filters: AccountFilterValues;
  content: AdminViewContent;
  onFilterChange: (patch: Record<string, string | null>) => void;
}): React.ReactNode {
  const { filters, content, onFilterChange } = props;
  const text = (key: keyof AdminViewContent): string => content[key].value;

  return (
    <>
      <FilterSelect
        id="filter-consent"
        label={text("filterConsent")}
        value={filters.consent}
        options={[
          { value: "all", label: text("consentAll") },
          { value: "granted", label: text("consentGranted") },
          { value: "revoked", label: text("consentRevoked") },
          { value: "none", label: text("consentNone") },
        ]}
        onValueChange={(value) =>
          onFilterChange({ consent: value === "all" ? null : value, cursor: null })
        }
      />
      <FilterSelect
        id="filter-policy"
        label={text("filterPolicy")}
        value={filters.policy}
        options={[
          { value: "all", label: text("policyAll") },
          { value: "active", label: text("policyActive") },
          { value: "archived", label: text("policyArchived") },
          { value: "none", label: text("policyNone") },
        ]}
        onValueChange={(value) =>
          onFilterChange({ policy: value === "all" ? null : value, cursor: null })
        }
      />
      <FilterDate
        id="filter-from"
        label={text("filterFrom")}
        value={filters.from.slice(0, 10)}
        onChange={(value) => onFilterChange({ from: value, cursor: null })}
      />
      <FilterDate
        id="filter-to"
        label={text("filterTo")}
        value={filters.to.slice(0, 10)}
        onChange={(value) => onFilterChange({ to: value, cursor: null })}
      />
    </>
  );
}

/** 单个下拉筛选（标签 + Trigger + 选项） */
function FilterSelect(props: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onValueChange: (value: string) => void;
}): React.ReactNode {
  const { id, label, value, options, onValueChange } = props;

  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger id={id} className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** 单个日期筛选 */
function FilterDate(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}): React.ReactNode {
  const { id, label, value, onChange } = props;

  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        className="w-40"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
