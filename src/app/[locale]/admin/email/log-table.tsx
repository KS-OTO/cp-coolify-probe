"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import {
  errorHint,
  shortMessageId,
  statusClassName,
  statusLabel,
  type LogRow,
} from "./log-panel-utils";
import type { EmailContent } from "./smtp-fields";

interface LogTableProps {
  content: EmailContent;
  logs: LogRow[];
  onSelect: (log: LogRow) => void;
}

/** 错误列：稳定错误码 + 人话解释（未知码只展示原码）。 */
function ErrorCell({ content, log }: { content: EmailContent; log: LogRow }) {
  if (!log.errorCode) return <TableCell>—</TableCell>;
  return (
    <TableCell className="max-w-64 text-xs text-muted-foreground">
      <div className="flex flex-col gap-0.5">
        <code className="text-foreground">{log.errorCode}</code>
        <span className="truncate">{errorHint(content, log.errorCode)}</span>
      </div>
    </TableCell>
  );
}

/** 投递日志表格：行点击与详情按钮共用同一选中入口。 */
export function LogTable({ content, logs, onSelect }: LogTableProps) {
  const { formatDate } = useAppFormatter();
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{content.time}</TableHead>
            <TableHead>{content.colSentAt}</TableHead>
            <TableHead>{content.scenario}</TableHead>
            <TableHead>{content.source}</TableHead>
            <TableHead>{content.colRecipient}</TableHead>
            <TableHead>{content.colProvider}</TableHead>
            <TableHead>{content.status}</TableHead>
            <TableHead>{content.colAttempts}</TableHead>
            <TableHead>{content.colError}</TableHead>
            <TableHead>{content.colMessageId}</TableHead>
            <TableHead>{content.detail}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {logs.map((log) => (
            <TableRow key={log.id} className="cursor-pointer" onClick={() => onSelect(log)}>
              <TableCell className="whitespace-nowrap">
                {formatDate(new Date(log.createdAt), {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {log.sentAt
                  ? formatDate(new Date(log.sentAt), { dateStyle: "medium", timeStyle: "short" })
                  : "—"}
              </TableCell>
              <TableCell className="whitespace-nowrap">{log.scenario}</TableCell>
              <TableCell>{log.source}</TableCell>
              <TableCell className="max-w-56 break-all text-xs">{log.recipient ?? "—"}</TableCell>
              <TableCell>{log.providerName ?? content.providerNone}</TableCell>
              <TableCell>
                <Badge variant="outline" className={statusClassName(log)}>
                  {statusLabel(content, log)}
                </Badge>
              </TableCell>
              <TableCell className="font-mono text-xs">{log.attempts}</TableCell>
              <ErrorCell content={content} log={log} />
              <TableCell className="font-mono text-xs">{shortMessageId(log.messageId)}</TableCell>
              <TableCell>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(log);
                  }}
                >
                  {content.detail}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
