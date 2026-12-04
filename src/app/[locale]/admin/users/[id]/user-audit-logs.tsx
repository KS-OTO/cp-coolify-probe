"use client";

/**
 * 用户详情页审计日志卡（登录日志 / 操作日志）。
 *
 * 列定义、详情抽屉与取数全部复用 `@/app/[locale]/admin/audit/log-columns`，
 * 与独立审计页保持字段、列顺序和详情分组一致；本文件只负责 Tab 内卡片外壳、
 * 分页与抽屉开合状态。
 */

import { useCallback, useEffect, useState } from "react";
import type { ComponentType, ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { type AuditPageData } from "@/app/[locale]/admin/audit/audit-log-page";
import {
  USER_LOG_PAGE_SIZE,
  type LoginLogColumnsContent,
  type LoginLogItem,
  type OperationLogColumnsContent,
  type OperationLogItem,
  buildLoginLogColumns,
  buildOperationLogColumns,
  fetchLoginLogs,
  fetchOperationLogs,
} from "@/app/[locale]/admin/audit/log-columns";
import {
  LoginLogDetailDrawer,
  OperationLogDetailDrawer,
} from "@/app/[locale]/admin/audit/log-detail-drawers";
import { ListTable, type ListColumn } from "@/components/admin/list-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

/** 分页脚部（页码指示 + 上一页/下一页；由父卡传入状态） */
function PaginationFooter({
  page,
  totalPages,
  disabled,
  onPrev,
  onNext,
}: {
  page: number;
  totalPages: number;
  disabled: boolean;
  onPrev: () => void;
  onNext: () => void;
}): ReactNode {
  const content = useIntlayer("admin-user-detail");
  return (
    <div className="flex items-center justify-end gap-2">
      <span className="text-sm text-muted-foreground">
        {String(content.pageIndicator)
          .replace("{page}", String(page))
          .replace("{total}", String(totalPages))}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={page <= 1 || disabled}
        onClick={onPrev}
      >
        {String(content.prevPage)}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={page >= totalPages || disabled}
        onClick={onNext}
      >
        {String(content.nextPage)}
      </Button>
    </div>
  );
}

/** 用户审计日志卡属性 */
interface UserAuditLogCardProps<T extends { id: string }> {
  /** 卡标题（Tab 名称） */
  title: ReactNode;
  /** 列定义工厂（注入行内「详情」回调） */
  buildColumns: (onDetail: (row: T) => void) => Array<ListColumn<T>>;
  /** 分页取数（page 从 1 开始） */
  fetchPage: (page: number) => Promise<AuditPageData<T> | null>;
  /** 详情抽屉渲染（item 为 null 时抽屉关闭） */
  renderDrawer: (item: T | null, onClose: () => void) => ReactNode;
}

/** 用户审计日志表体属性 */
interface UserAuditLogBodyProps<T extends { id: string }> {
  /** 错误文案（null 表示无错误） */
  loadError: string | null;
  /** 是否加载中 */
  loading: boolean;
  /** 行数据 */
  rows: T[];
  /** 列定义 */
  columns: Array<ListColumn<T>>;
  /** 空态文案 */
  emptyText: ReactNode;
  /** 重试文案 */
  retryLabel: ReactNode;
  /** 重试回调 */
  onRetry: () => void;
}

/**
 * 用户审计日志表体（错误态 / 空态 / 表格三态）。
 *
 * @param props - 组件属性
 * @returns 表体 JSX
 */
function UserAuditLogBody<T extends { id: string }>({
  loadError,
  loading,
  rows,
  columns,
  emptyText,
  retryLabel,
  onRetry,
}: UserAuditLogBodyProps<T>): ReactNode {
  if (loadError) {
    return (
      <div className="flex items-center gap-2">
        <p className="text-sm text-destructive">{loadError}</p>
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          {retryLabel}
        </Button>
      </div>
    );
  }
  if (rows.length === 0 && !loading) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  return <ListTable columns={columns} rows={rows} rowKey={(row) => row.id} />;
}

/** 取数结果（key = 页码:重试令牌；用于派生加载态与错误态） */
interface UserAuditLogResult<T> {
  key: string;
  rows: T[];
  total: number;
  error: string | null;
}

/**
 * 用户审计日志卡：分页取数 + 列定义表格 + 详情抽屉。
 *
 * @param props - 组件属性
 * @returns 卡片 JSX
 */
function UserAuditLogCard<T extends { id: string }>({
  title,
  buildColumns,
  fetchPage,
  renderDrawer,
}: UserAuditLogCardProps<T>): ReactNode {
  const content = useIntlayer("admin-user-detail");
  const shared = useIntlayer("admin-pages");
  const [page, setPage] = useState(1);
  const [retryToken, setRetryToken] = useState(0);
  const [detailItem, setDetailItem] = useState<T | null>(null);
  const [result, setResult] = useState<UserAuditLogResult<T> | null>(null);
  const requestKey = `${page}:${retryToken}`;

  // 派生态：当前请求尚未返回即加载中；错误仅对当前 key 生效
  const loading = result?.key !== requestKey;
  const rows = result?.rows ?? [];
  const total = result?.total ?? 0;
  const loadError = result?.key === requestKey ? result.error : null;
  const totalPages = Math.max(1, Math.ceil(total / USER_LOG_PAGE_SIZE));

  useEffect(() => {
    let cancelled = false;
    const key = `${page}:${retryToken}`;
    void (async () => {
      const data = await fetchPage(page);
      if (cancelled) return;
      setResult({
        key,
        rows: data?.items ?? [],
        total: data?.total ?? 0,
        error: data ? null : String(content.loadFailed),
      });
    })();
    return () => {
      cancelled = true;
    };
    // content.loadFailed 为字典常量；fetchPage 由调用方 useCallback 稳定派生
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- 同 audit-log-page：字典取值在异步块内被规则漏检
  }, [fetchPage, page, retryToken, content.loadFailed]);

  const columns = buildColumns(setDetailItem);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <UserAuditLogBody
          loadError={loadError}
          loading={loading}
          rows={rows}
          columns={columns}
          emptyText={content.logsEmpty}
          retryLabel={shared["admin-pages.retry"]}
          onRetry={() => setRetryToken((current) => current + 1)}
        />
        <PaginationFooter
          page={page}
          totalPages={totalPages}
          disabled={loading}
          onPrev={() => setPage((current) => Math.max(1, current - 1))}
          onNext={() => setPage((current) => current + 1)}
        />
      </CardContent>
      {renderDrawer(detailItem, () => setDetailItem(null))}
    </Card>
  );
}

/** 登录/操作日志卡共享外壳（取数 + 列 + 抽屉）。 */
function UserLogsCard<T extends { id: string }, C extends object>({
  userId,
  title,
  logContent,
  fetchLogs,
  buildColumns,
  renderDrawer,
}: {
  userId: string;
  title: ReactNode;
  logContent: C;
  fetchLogs: (
    page: number,
    userId: string,
    queryFailed: string,
    size: number,
  ) => Promise<{ items: T[]; total: number } | null>;
  buildColumns: (args: {
    logContent: C;
    formatDate: ReturnType<typeof useAppFormatter>["formatDate"];
    detailLabel: ReactNode;
    onDetail: (item: T) => void;
  }) => ListColumn<T>[];
  renderDrawer: (item: T | null, onClose: () => void) => ReactNode;
}): ReactNode {
  const shared = useIntlayer("admin-pages");
  const { formatDate } = useAppFormatter();
  const queryFailed = String(shared["admin-pages.queryFailed"]);
  const fetchPage = useCallback(
    (page: number) => fetchLogs(page, userId, queryFailed, USER_LOG_PAGE_SIZE),
    [fetchLogs, queryFailed, userId],
  );
  return (
    <UserAuditLogCard<T>
      title={title}
      fetchPage={fetchPage}
      buildColumns={(onDetail) =>
        buildColumns({
          logContent,
          formatDate,
          detailLabel: shared["admin-pages.detail"],
          onDetail,
        })
      }
      renderDrawer={renderDrawer}
    />
  );
}

type LogKind = "login" | "operation";
type DetailContent = ReturnType<typeof useIntlayer<"admin-user-detail">>;
type FormatDate = ReturnType<typeof useAppFormatter>["formatDate"];
type LogFetcher<T> = (
  page: number,
  userId: string,
  queryFailed: string,
  size: number,
) => Promise<{ items: T[]; total: number } | null>;
type LogBuilder<T, C> = (args: {
  logContent: C;
  formatDate: FormatDate;
  detailLabel: ReactNode;
  onDetail: (item: T) => void;
}) => ListColumn<T>[];
type LogDrawer<T, C> = ComponentType<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: T | null;
  content: C;
  formatDate: FormatDate;
}>;

interface LogCardConfig<T extends { id: string }, C extends object> {
  dict: "admin-login-log" | "admin-operation-log";
  title: (content: DetailContent) => ReactNode;
  fetch: LogFetcher<T>;
  build: LogBuilder<T, C>;
  Drawer: LogDrawer<T, C>;
}

const LOGIN_CARD: LogCardConfig<LoginLogItem, LoginLogColumnsContent> = {
  dict: "admin-login-log",
  title: (content) => content.loginLogsTab,
  fetch: fetchLoginLogs,
  build: ({ logContent, ...rest }) => buildLoginLogColumns({ content: logContent, ...rest }),
  Drawer: LoginLogDetailDrawer,
};

const OPERATION_CARD: LogCardConfig<OperationLogItem, OperationLogColumnsContent> = {
  dict: "admin-operation-log",
  title: (content) => content.opLogsTab,
  fetch: fetchOperationLogs,
  build: ({ logContent, ...rest }) => buildOperationLogColumns({ content: logContent, ...rest }),
  Drawer: OperationLogDetailDrawer,
};

function renderLogsCard<T extends { id: string }, C extends object>(
  config: LogCardConfig<T, C>,
  args: { userId: string; content: DetailContent; logContent: C; formatDate: FormatDate },
): ReactNode {
  const Drawer = config.Drawer;
  return (
    <UserLogsCard<T, C>
      userId={args.userId}
      title={config.title(args.content)}
      logContent={args.logContent}
      fetchLogs={config.fetch}
      buildColumns={config.build}
      renderDrawer={(item, onClose) => (
        <Drawer
          open={item !== null}
          onOpenChange={(open) => {
            void (!open && onClose());
          }}
          item={item}
          content={args.logContent}
          formatDate={args.formatDate}
        />
      )}
    />
  );
}

/** 登录/操作日志卡（按 kind 选择字典与抽屉）。 */
function UserLogsCardByKind({ userId, kind }: { userId: string; kind: LogKind }) {
  const content = useIntlayer("admin-user-detail");
  const { formatDate } = useAppFormatter();
  const loginContent = useIntlayer("admin-login-log");
  const operationContent = useIntlayer("admin-operation-log");
  return kind === "login"
    ? renderLogsCard(LOGIN_CARD, { userId, content, logContent: loginContent, formatDate })
    : renderLogsCard(OPERATION_CARD, {
        userId,
        content,
        logContent: operationContent,
        formatDate,
      });
}

/**
 * #138：目标用户登录日志卡（数据走 adminListLoginLogs 的 userId 筛选）。
 *
 * @param props - 组件属性
 * @returns 登录日志卡
 */
export function UserLoginLogsCard({ userId }: { userId: string }): ReactNode {
  return <UserLogsCardByKind userId={userId} kind="login" />;
}

/**
 * #138：目标用户操作日志卡（数据走 adminListOperationLogs 的 userId 筛选）。
 *
 * @param props - 组件属性
 * @returns 操作日志卡
 */
export function UserOperationLogsCard({ userId }: { userId: string }): ReactNode {
  return <UserLogsCardByKind userId={userId} kind="operation" />;
}
