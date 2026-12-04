"use client";

import { toast } from "sonner";

import type { EmailScenarioKey } from "@/lib/email/domain";

import type { EmailContent } from "./smtp-fields";

export interface LogRow {
  id: string;
  /** 逻辑投递 ID（详情时间线聚合键） */
  sourceId: string;
  scenario: EmailScenarioKey;
  source: string;
  status: "pending" | "processing" | "accepted" | "failed" | "dead";
  attempts: number;
  errorCode: string | null;
  providerId: string | null;
  providerName: string | null;
  messageId: string | null;
  /** 收件人邮箱（管理端可见；历史 delivery log 无密文时为 null） */
  recipient: string | null;
  createdAt: Date | string;
  sentAt: Date | string | null;
  availableAt: Date | string | null;
}

export type LogStatusFilter =
  | "all"
  | "attention"
  | "pending"
  | "processing"
  | "accepted"
  | "failed"
  | "dead";

export interface LogFilters {
  status: LogStatusFilter;
  scenario: string;
  providerId: string;
  keyword: string;
  page: number;
}

export const PAGE_SIZE = 20;

export const INITIAL_FILTERS: LogFilters = {
  status: "all",
  scenario: "all",
  providerId: "all",
  keyword: "",
  page: 1,
};

/** 统一状态文案：outbox pending 按 attempts 区分排队/重试。 */
export function statusLabel(content: EmailContent, log: LogRow): string {
  if (log.status === "pending") {
    return log.attempts > 0 ? String(content.statusRetrying) : String(content.statusQueued);
  }
  if (log.status === "processing") return String(content.statusProcessing);
  if (log.status === "accepted") return String(content.statusAccepted);
  if (log.status === "failed") return String(content.statusFailed);
  return String(content.statusDead);
}

export function statusClassName(log: LogRow): string {
  if (log.status === "accepted") return "bg-info/10 text-info";
  if (log.status === "failed" || log.status === "dead") {
    return "bg-destructive/10 text-destructive";
  }
  if (log.status === "pending" && log.attempts > 0) return "bg-warning/10 text-warning";
  if (log.status === "processing") return "bg-info/10 text-info";
  return "bg-muted/10 text-muted-foreground";
}

const ERROR_HINT_KEYS: Record<string, keyof EmailContent> = {
  NO_ACTIVE_PROVIDER: "errorNoActiveProvider",
  SCENARIO_DISABLED: "errorScenarioDisabled",
  SMTP_DNS_FAILED: "errorSmtpDns",
  SMTP_CONNECT_FAILED: "errorSmtpConnect",
  SMTP_TLS_FAILED: "errorSmtpTls",
  SMTP_AUTH_FAILED: "errorSmtpAuth",
  SMTP_RECIPIENT_REJECTED: "errorSmtpRecipient",
  SMTP_SEND_FAILED: "errorSmtpSend",
  INVALID_EVENT_PAYLOAD: "errorInvalidPayload",
};

/** 错误码 → 人话解释（白名单；未知码只展示原码）。 */
export function errorHint(content: EmailContent, code: string | null): string | null {
  if (!code) return null;
  const key = ERROR_HINT_KEYS[code];
  return key ? String(content[key]) : String(content.errorUnknown);
}

export function shortMessageId(id: string | null): string {
  if (!id) return "—";
  return id.length > 28 ? `${id.slice(0, 14)}…${id.slice(-10)}` : id;
}

export async function copyText(value: string, success: string, failure: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(success);
  } catch {
    toast.error(failure);
  }
}
