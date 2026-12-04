"use client";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { LogDetailSheet } from "./log-detail-sheet";
import { LogFilterBar } from "./log-filter-bar";
import { type LogRow, type LogStatusFilter } from "./log-panel-utils";
import { LogTable } from "./log-table";
import type { EmailContent } from "./smtp-fields";
import { useLogQuery } from "./use-log-query";

export type { LogRow, LogStatusFilter } from "./log-panel-utils";

interface LogPanelProps {
  content: EmailContent;
  initialLogs: LogRow[];
  initialTotal: number;
  scenarios: Array<{ scenario: { scenarioKey: string; name: string } }>;
  providers: Array<{ id: string; name: string }>;
  onGoToProviders: () => void;
  initialStatus?: LogStatusFilter | undefined;
}

interface PaginationProps {
  content: EmailContent;
  page: number;
  total: number;
  totalPages: number;
  loading: boolean;
  onGoToPage: (page: number) => void;
}

function Pagination({ content, page, total, totalPages, loading, onGoToPage }: PaginationProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>{String(content.totalRecords).replace("{count}", String(total))}</span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading || page <= 1}
          onClick={() => onGoToPage(page - 1)}
        >
          {content.prevPage}
        </Button>
        <span>
          {page} / {totalPages}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading || page >= totalPages}
          onClick={() => onGoToPage(page + 1)}
        >
          {content.nextPage}
        </Button>
      </div>
    </div>
  );
}

/** 投递日志列表面板：服务端筛选/分页 + 详情抽屉。 */
export function LogPanel(props: LogPanelProps) {
  const { content, initialLogs, initialTotal, scenarios, providers, onGoToProviders } = props;
  const { formatDate } = useAppFormatter();
  const query = useLogQuery({
    content,
    initialLogs,
    initialTotal,
    initialStatus: props.initialStatus,
  });
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{content.logs}</CardTitle>
          <CardDescription>{content.logsDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <LogFilterBar
            content={content}
            filters={query.filters}
            scenarios={scenarios}
            providers={providers}
            loading={query.loading}
            lastUpdatedAt={query.lastUpdatedAt}
            onPatch={query.patch}
            onKeywordChange={query.setKeyword}
            onSearch={query.search}
            onRefresh={query.refresh}
            formatTime={(value) => formatDate(value, { timeStyle: "medium" })}
          />
          {query.error ? (
            <Alert>
              <AlertTitle>{query.error}</AlertTitle>
            </Alert>
          ) : null}
          {query.logs.length === 0 ? (
            <Alert>
              <AlertTitle>{content.emptyLogs}</AlertTitle>
            </Alert>
          ) : (
            <LogTable content={content} logs={query.logs} onSelect={query.selectLog} />
          )}
          <Pagination
            content={content}
            page={query.filters.page}
            total={query.total}
            totalPages={query.totalPages}
            loading={query.loading}
            onGoToPage={query.goToPage}
          />
        </CardContent>
      </Card>
      <LogDetailSheet
        content={content}
        selected={query.selected}
        onClose={query.clearSelected}
        onGoToProviders={onGoToProviders}
      />
    </>
  );
}
