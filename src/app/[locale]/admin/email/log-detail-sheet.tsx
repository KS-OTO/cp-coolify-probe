"use client";

import { Copy } from "lucide-react";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { DeliveryTimeline } from "./delivery-timeline";
import { copyText, errorHint, statusClassName, statusLabel, type LogRow } from "./log-panel-utils";
import type { EmailContent } from "./smtp-fields";

interface CopyValueProps {
  content: EmailContent;
  display: string;
  value: string;
  mono?: boolean | undefined;
}

function CopyValue({ content, display, value, mono }: CopyValueProps) {
  return (
    <dd className={`flex items-center gap-2 break-all${mono ? " font-mono text-xs" : ""}`}>
      {display}
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-6"
        aria-label={content.copy}
        onClick={() => void copyText(value, String(content.copied), String(content.copyFailed))}
      >
        <Copy className="size-3.5" />
      </Button>
    </dd>
  );
}

interface DetailGridProps {
  content: EmailContent;
  log: LogRow;
  formatDate: ReturnType<typeof useAppFormatter>["formatDate"];
}

function DetailGrid({ content, log, formatDate }: DetailGridProps) {
  const hint = errorHint(content, log.errorCode);
  return (
    <dl className="grid grid-cols-[8rem_1fr] gap-2">
      <dt className="text-muted-foreground">{content.labelRecordId}</dt>
      <CopyValue content={content} display={log.id} value={log.id} mono />
      <dt className="text-muted-foreground">{content.source}</dt>
      <dd>{log.source}</dd>
      <dt className="text-muted-foreground">{content.colProvider}</dt>
      <dd>{log.providerName ?? content.providerNone}</dd>
      <dt className="text-muted-foreground">{content.colAttempts}</dt>
      <dd>{log.attempts}</dd>
      <dt className="text-muted-foreground">{content.time}</dt>
      <dd>
        {formatDate(new Date(log.createdAt), {
          dateStyle: "medium",
          timeStyle: "medium",
        })}
      </dd>
      <dt className="text-muted-foreground">{content.colSentAt}</dt>
      <dd>
        {log.sentAt
          ? formatDate(new Date(log.sentAt), { dateStyle: "medium", timeStyle: "medium" })
          : "—"}
      </dd>
      <dt className="text-muted-foreground">{content.colError}</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <code>{log.errorCode ?? "—"}</code>
        {hint ? <span className="text-muted-foreground">{hint}</span> : null}
      </dd>
      <dt className="text-muted-foreground">{content.colRecipient}</dt>
      {log.recipient ? (
        <CopyValue content={content} display={log.recipient} value={log.recipient} />
      ) : (
        <dd>—</dd>
      )}
      <dt className="text-muted-foreground">{content.colMessageId}</dt>
      {log.messageId ? (
        <CopyValue content={content} display={log.messageId} value={log.messageId} mono />
      ) : (
        <dd>—</dd>
      )}
    </dl>
  );
}

interface LogDetailSheetProps {
  content: EmailContent;
  selected: LogRow | null;
  onClose: () => void;
  onGoToProviders: () => void;
}

/** 详情抽屉：轨迹、时间线、复制与失败引导。 */
export function LogDetailSheet(props: LogDetailSheetProps) {
  const { content, selected, onClose, onGoToProviders } = props;
  const { formatDate } = useAppFormatter();
  const failed = selected?.status === "failed" || selected?.status === "dead";
  return (
    <Sheet
      open={selected !== null}
      onOpenChange={(open) => {
        void (!open && onClose());
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{content.logDetailTitle}</SheetTitle>
          <SheetDescription>{content.logDetailDescription}</SheetDescription>
        </SheetHeader>
        {selected ? (
          <div className="flex flex-col gap-3 px-4 pb-6 text-sm">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={statusClassName(selected)}>
                {statusLabel(content, selected)}
              </Badge>
              <span className="text-muted-foreground">{selected.scenario}</span>
            </div>
            <DetailGrid content={content} log={selected} formatDate={formatDate} />
            <DeliveryTimeline content={content} log={selected} />
            {selected.status === "accepted" ? (
              <Alert>
                <AlertTitle>{content.acceptedNotDelivered}</AlertTitle>
              </Alert>
            ) : null}
            {failed ? (
              <Button type="button" variant="outline" onClick={onGoToProviders}>
                {content.goToProviders}
              </Button>
            ) : null}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
