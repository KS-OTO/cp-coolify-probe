"use client";

import { useEffect, useState } from "react";

import { adminGetEmailDeliveryTimeline } from "@/actions/email";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import {
  type AttemptRow,
  type DateFormatter,
  TimelineAttemptsList,
} from "./delivery-timeline-items";
import type { LogRow } from "./log-panel-utils";
import type { EmailContent } from "./smtp-fields";

/** 拉取一条逻辑投递的全部尝试；key 变化前返回旧数据（以 key 对齐）。 */
function useTimelineAttempts(source: LogRow["source"], key: string): AttemptRow[] | null {
  const [loaded, setLoaded] = useState<{ key: string; rows: AttemptRow[] } | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const result = await adminGetEmailDeliveryTimeline({ source, sourceId: key });
        if (alive) setLoaded({ key, rows: result.ok ? ((result.data ?? []) as AttemptRow[]) : [] });
      } catch {
        if (alive) setLoaded({ key, rows: [] });
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, source]);
  return loaded?.key === key ? loaded.rows : null;
}

/** 时间线主体：加载中 / 无记录 / 接力列表三态。 */
function TimelineBody({
  attempts,
  content,
  formatDate,
}: {
  attempts: AttemptRow[] | null;
  content: EmailContent;
  formatDate: DateFormatter;
}) {
  if (attempts === null) {
    return <p className="text-muted-foreground text-xs">{content.loading}</p>;
  }
  if (attempts.length === 0) {
    return <p className="text-muted-foreground text-xs">{content.timelineNoAttempts}</p>;
  }
  return <TimelineAttemptsList attempts={attempts} content={content} formatDate={formatDate} />;
}

/** 多账号接力时间线：A 失败 → B 失败 → C 成功（含额度跳过记录）。 */
export function DeliveryTimeline({ content, log }: { content: EmailContent; log: LogRow }) {
  const { formatDate } = useAppFormatter();
  const key = log.sourceId || log.id;
  const attempts = useTimelineAttempts(log.source, key);

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{content.timeline}</h3>
      <TimelineBody attempts={attempts} content={content} formatDate={formatDate} />
    </div>
  );
}
