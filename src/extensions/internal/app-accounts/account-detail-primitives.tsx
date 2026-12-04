"use client";

/**
 * A13 展示层共用零件：字典/契约类型、取值与格式化小工具、键值行、指标卡。
 *
 * 拆出独立文件以便 `account-detail-sections.tsx` 与 `account-detail-activity.tsx`
 * 共用同一套类型，且各自文件保持在 500 行以内。
 */
import { cn } from "cn";

import { client } from "@/lib/api/client";
import type { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import type accountDetailDictionary from "./account-detail.content";

/** 字典节点形态（intlayer `t()` 运行时带 `.value`） */
export type Copy = { value: string };

/** A13 字典形态（视图与测试共用） */
export type DetailContent = { [K in keyof typeof accountDetailDictionary.content]: Copy };

/** 详情输出（`appAccountsAdmin.get`） */
export type AccountDetail = Awaited<ReturnType<typeof client.appAccountsAdmin.get>>;

/** 设备行（`appAccountsAdmin.listDevices` items） */
export type AccountDevice = Awaited<
  ReturnType<typeof client.appAccountsAdmin.listDevices>
>["items"][number];

/** 同意行（`appAccountsAdmin.listConsents` items） */
export type AccountConsent = Awaited<
  ReturnType<typeof client.appAccountsAdmin.listConsents>
>["items"][number];

/** 最近活动（`appAccountsAdmin.recentActivity`） */
export type AccountActivity = Awaited<ReturnType<typeof client.appAccountsAdmin.recentActivity>>;

/** v1 遗留规则文件行（`appAccountsAdmin.listLegacyRuleFiles` items） */
export interface AccountRuleFile {
  /** 文件记录 ID */
  id: string;
  /** 文件名 */
  name: string;
  /** 字节大小 */
  sizeBytes: number;
  /** JSONL 行数 */
  lineCount: number;
  /** 版本 */
  version: number;
  /** 最近写入设备 */
  lastDeviceId: string | null;
  /** 创建时间（ISO） */
  createdAt: string;
  /** 最近更新时间（ISO） */
  updatedAt: string;
}

/** 格式化器（`useAppFormatter()` 返回值） */
export type Formatter = ReturnType<typeof useAppFormatter>;

/** 各 tab 的键 */
export type DetailTab = "overview" | "policy" | "devices" | "activity" | "legacy";

/** 取值小工具：`copy` 缺键时回退空串，避免运行时抛错 */
export const text = (copy: Copy | undefined): string => copy?.value ?? "";

/** 时间展示：空值走占位，其余按 locale 短格式 */
export function stamp(value: string | null, format: Formatter, placeholder: string): string {
  if (!value) return placeholder;
  return format.formatDate(new Date(value), { dateStyle: "medium", timeStyle: "short" });
}

/** 键值对行 */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-all">{children}</dd>
    </div>
  );
}

/** 指标卡 */
export function Metric({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "muted" | "warning";
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-lg font-semibold tabular-nums",
          tone === "muted" && "text-muted-foreground",
          tone === "warning" && "text-warning",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
