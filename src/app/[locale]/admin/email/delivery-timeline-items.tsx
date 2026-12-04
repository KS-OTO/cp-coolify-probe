"use client";

/**
 * 投递时间线条目渲染（状态徽标、优先级/次数/耗时元信息）。
 *
 * @remarks 从 `delivery-timeline.tsx` 拆出，保持容器组件只编排数据加载。
 */
import type { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import type { EmailContent } from "./smtp-fields";

/** 单次投递尝试（SMTP 尝试或额度跳过） */
export interface AttemptRow {
  id: string;
  providerName: string | null;
  priority: number | null;
  attemptNo: number | null;
  status: "accepted" | "failed" | "skipped";
  errorCode: string | null;
  durationMs: number | null;
  createdAt: string | Date;
}

/** 日期格式化函数类型。 */
export type DateFormatter = ReturnType<typeof useAppFormatter>["formatDate"];

function attemptStatusLabel(content: EmailContent, status: AttemptRow["status"]): string {
  if (status === "accepted") return String(content.statusAccepted);
  if (status === "skipped") return String(content.statusSkipped);
  return String(content.statusFailed);
}

function statusClass(status: AttemptRow["status"]): string {
  if (status === "accepted") return "text-success";
  if (status === "skipped") return "text-muted-foreground";
  return "text-destructive";
}

function AttemptItem({
  attempt,
  content,
  formatDate,
}: {
  attempt: AttemptRow;
  content: EmailContent;
  formatDate: DateFormatter;
}) {
  const meta = [
    attempt.priority !== null
      ? String(content.timelinePriority).replace("{{priority}}", String(attempt.priority))
      : null,
    attempt.attemptNo !== null
      ? String(content.timelineAttemptNo).replace("{{n}}", String(attempt.attemptNo))
      : null,
    attempt.durationMs !== null
      ? String(content.timelineDuration).replace("{{ms}}", String(attempt.durationMs))
      : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-2">
        <span>{formatDate(new Date(attempt.createdAt), { timeStyle: "medium" })}</span>
        <span className="font-medium text-foreground">
          {attempt.providerName ?? String(content.providerNone)}
        </span>
        <span className={statusClass(attempt.status)}>
          {attemptStatusLabel(content, attempt.status)}
        </span>
        {attempt.errorCode ? <code>{attempt.errorCode}</code> : null}
      </span>
      {meta.length > 0 ? <span>{meta.join(" · ")}</span> : null}
    </li>
  );
}

/** 多账号接力列表（A 失败 → B 失败 → C 成功）。 */
export function TimelineAttemptsList({
  attempts,
  content,
  formatDate,
}: {
  attempts: readonly AttemptRow[];
  content: EmailContent;
  formatDate: DateFormatter;
}) {
  return (
    <ol className="flex flex-col gap-2 border-l pl-3 text-xs text-muted-foreground">
      {attempts.map((attempt) => (
        <AttemptItem key={attempt.id} attempt={attempt} content={content} formatDate={formatDate} />
      ))}
    </ol>
  );
}
