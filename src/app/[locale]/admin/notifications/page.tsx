"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { Check, CheckCheck } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import {
  adminListNotifications,
  adminMarkAllNotificationsRead,
  adminMarkNotificationRead,
} from "@/actions/notifications";
import {
  AdminPageHeader,
  ListCard,
  ListPagination,
  ListTable,
  RowActions,
  runListAction,
  type ListColumn,
} from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import StatusTag from "@/components/semantic/StatusTag";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter, type UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { useUrlFilters } from "@/lib/ui/use-url-filters";

import { SendNotificationDialog } from "./send-notification-dialog";

/** 通知类型（与 db/schema/notifications 枚举一致） */
type NotificationType = "system" | "security" | "todo";

/** 状态筛选 Tab 值 */
type StatusFilter = "all" | "unread" | "read";

/** 通知列表项 */
interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  content: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

/** 单页条数 */
const PAGE_SIZE = 20;

/** 列表 URL 参数缺省值（键集合即白名单） */
const NOTIFICATION_LIST_DEFAULTS = { page: "1", tab: "all" } as const;

/** URL 页码 → 正整数（非法值回落第 1 页） */
function toNotificationPage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** URL tab → 状态筛选（非法值回落全部） */
function toStatusFilter(raw: string | undefined): StatusFilter {
  return raw === "unread" || raw === "read" ? raw : "all";
}

/** 通知类型 → Badge 配色（shadcn 语义类，暗黑模式自适应） */
const TYPE_BADGE_CLASS: Record<string, string> = {
  system: "bg-info/10 text-info",
  security: "bg-destructive/10 text-destructive",
  todo: "bg-warning/10 text-warning",
};

/** 未知类型的 Badge 兜底配色 */
const FALLBACK_BADGE_CLASS = "bg-muted text-muted-foreground";

/** admin-notifications 字典类型 */
type NotifContent = ReturnType<typeof useIntlayer<"admin-notifications">>;

/** 拉取结果：成功带数据，失败带错误码（页面据此区分 FORBIDDEN 与可重试故障） */
type FetchNotificationsResult =
  | { ok: true; data: { items: NotificationItem[]; total: number; unreadCount: number } }
  | { ok: false; code: string | null };

/** 拉取当前 Tab 页数据（status 筛选由 Server Action 支持） */
async function fetchNotifications(
  page: number,
  tab: StatusFilter,
): Promise<FetchNotificationsResult> {
  try {
    const res = await adminListNotifications({ page, pageSize: PAGE_SIZE, status: tab });
    if (!res.ok) {
      return { ok: false, code: res.error?.code ?? null };
    }
    return {
      ok: true,
      data: contractInput<{ items: NotificationItem[]; total: number; unreadCount: number }>(
        res.data,
      ),
    };
  } catch {
    return { ok: false, code: null };
  }
}

/** 标记单条已读参数 */
interface MarkReadOptions {
  /** 目标通知 id */
  id: string;
  /** admin-notifications 字典 */
  content: NotifContent;
  /** 成功后的列表刷新 */
  reload: () => void;
  /** 标记进行中的 id 写入器 */
  setMarking: (id: string | null) => void;
}

/** 标记单条已读（成功后刷新列表，进行中禁用该行按钮） */
async function runMarkRead(options: MarkReadOptions): Promise<void> {
  const { id, content, reload, setMarking } = options;
  setMarking(id);
  await runListAction({
    run: () => adminMarkNotificationRead(id),
    successText: content.msgMarkedRead,
    failureText: content.msgMarkFailed,
    onSuccess: reload,
    onSettled: () => setMarking(null),
  });
}

/** 全部标记已读参数 */
interface MarkAllReadOptions {
  /** admin-notifications 字典 */
  content: NotifContent;
  /** 成功后的列表刷新 */
  reload: () => void;
  /** 批量标记进行中写入器 */
  setMarking: (marking: boolean) => void;
}

/** 全部标记已读（成功后刷新列表，进行中禁用顶部按钮） */
async function runMarkAllRead(options: MarkAllReadOptions): Promise<void> {
  const { content, reload, setMarking } = options;
  setMarking(true);
  await runListAction({
    run: () => adminMarkAllNotificationsRead(),
    successText: content.msgMarkedAllRead,
    failureText: content.msgMarkFailed,
    onSuccess: reload,
    onSettled: () => setMarking(false),
  });
}

/** 顶部"全部已读"按钮参数 */
interface MarkAllButtonOptions {
  /** 批量标记进行中 */
  markingAll: boolean;
  /** 未读数（为 0 时按钮禁用） */
  unreadCount: number;
  /** admin-notifications 字典 */
  content: NotifContent;
  /** 点击回调 */
  onMarkAll: () => void;
}

/** 顶部"全部已读"按钮 */
function renderMarkAllButton(options: MarkAllButtonOptions): ReactNode {
  const { markingAll, unreadCount, content, onMarkAll } = options;
  return (
    <Button variant="outline" onClick={onMarkAll} disabled={markingAll || unreadCount === 0}>
      <CheckCheck className="mr-2 size-4" aria-hidden="true" />
      {content.markAllRead}
    </Button>
  );
}

/** Tab 栏（未读 Tab 展示未读数徽标） */
function renderTabsList(unreadCount: number, content: NotifContent): ReactNode {
  return (
    <TabsList>
      <TabsTrigger value="all">{content.tabAll}</TabsTrigger>
      <TabsTrigger value="unread">
        {content.tabUnread}
        {unreadCount > 0 ? (
          <Badge variant="secondary" className="ml-1.5 rounded-full px-1.5 text-xs">
            {unreadCount}
          </Badge>
        ) : null}
      </TabsTrigger>
      <TabsTrigger value="read">{content.tabRead}</TabsTrigger>
    </TabsList>
  );
}

/** 通知类型文案（未知类型归入待办文案，配色另有兜底） */
function typeLabel(type: string, content: NotifContent): ReactNode {
  if (type === "system") return content.typeSystem;
  if (type === "security") return content.typeSecurity;
  return content.typeTodo;
}

/** 通知表格列定义工厂参数 */
interface NotificationColumnsOptions {
  /** admin-notifications 字典 */
  content: NotifContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 正在标记已读的通知 id（该行按钮禁用） */
  markingId: string | null;
  /** 单条标记已读回调 */
  onMarkRead: (id: string) => void;
}

/**
 * 通知表格列定义（6 列；操作列复用 {@link RowActions}）。
 *
 * 已读行不渲染行操作；未读行的"标为已读"仅在自身标记进行中禁用。
 *
 * @param options - 列定义参数
 * @returns 6 列的定义数组
 */
function buildNotificationColumns(
  options: NotificationColumnsOptions,
): Array<ListColumn<NotificationItem>> {
  const { content, formatDate, markingId, onMarkRead } = options;
  return [
    {
      key: "title",
      header: content.colTitle,
      cellClassName: "max-w-48 font-medium",
      render: (n) => (
        <span className={n.isRead ? "text-muted-foreground" : undefined}>{n.title}</span>
      ),
    },
    {
      key: "content",
      header: content.colContent,
      cellClassName: "max-w-72 truncate text-sm text-muted-foreground",
      render: (n) => n.content,
    },
    {
      key: "type",
      header: content.colType,
      render: (n) => (
        <Badge variant="outline" className={TYPE_BADGE_CLASS[n.type] ?? FALLBACK_BADGE_CLASS}>
          {typeLabel(n.type, content)}
        </Badge>
      ),
    },
    {
      key: "status",
      header: content.colStatus,
      render: (n) =>
        n.isRead ? (
          <StatusTag status="success" text={content.statusRead} />
        ) : (
          <StatusTag status="pending" text={content.statusUnread} />
        ),
    },
    {
      key: "time",
      header: content.colTime,
      cellClassName: "text-sm text-muted-foreground",
      render: (n) => formatDate(new Date(n.createdAt), { dateStyle: "medium", timeStyle: "short" }),
    },
    {
      key: "actions",
      header: content.colActions,
      align: "right",
      render: (n) =>
        n.isRead ? null : (
          <RowActions
            actions={[
              {
                key: "markRead",
                label: (
                  <>
                    <Check className="mr-1 size-3.5" aria-hidden="true" />
                    {content.actionMarkRead}
                  </>
                ),
                variant: "ghost",
                disabled: markingId === n.id,
                onClick: () => onMarkRead(n.id),
              },
            ]}
          />
        ),
    },
  ];
}

/** 列表卡片参数 */
interface NotificationCardOptions {
  /** 当前页数据 */
  items: NotificationItem[];
  /** 是否加载中 */
  loading: boolean;
  /** 错误文案（null 表示无错误） */
  error: string | null;
  /** 是否处于筛选无结果（非"全部"Tab 且无数据） */
  showNoResult: boolean;
  /** 权限不足（FORBIDDEN）时渲染禁止访问空态 */
  forbidden: boolean;
  /** 正在标记已读的通知 id */
  markingId: string | null;
  /** admin-notifications 字典 */
  content: NotifContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 错误重试回调 */
  onRetry: () => void;
  /** 单条标记已读回调 */
  onMarkRead: (id: string) => void;
}

/** 列表卡片（表格 + 空态/错误/加载三态由 LoadingState 管理） */
function renderNotificationCard(options: NotificationCardOptions): ReactNode {
  const {
    items,
    loading,
    error,
    forbidden,
    showNoResult,
    markingId,
    content,
    formatDate,
    onRetry,
    onMarkRead,
  } = options;
  const isEmpty = items.length === 0 && !showNoResult;
  return (
    <LoadingState
      loading={loading}
      error={error}
      errorType={forbidden ? "forbidden" : "error"}
      isEmpty={isEmpty}
      onRetry={onRetry}
    >
      <ListCard>
        {showNoResult ? (
          <EmptyState type="no-result" fullscreen={false} />
        ) : (
          <ListTable
            columns={buildNotificationColumns({ content, formatDate, markingId, onMarkRead })}
            rows={items}
            rowKey={(row) => row.id}
          />
        )}
      </ListCard>
    </LoadingState>
  );
}

/**
 * A10 消息通知管理页（shadcn 体系）。
 *
 * - Tabs：全部 / 未读 / 已读 状态筛选（未读 Tab 展示未读数徽标）
 * - 列表：标题 / 内容 / 类型 / 状态 / 时间 / 操作（公共层 ListTable 列定义驱动）
 * - 行操作：标为已读（仅未读行）；顶部"全部已读"按钮
 * - loading / error / empty 三态由 LoadingState 统一管理
 * - 分页条复用公共层 ListPagination（加载中或无数据时不渲染）
 *
 * @returns 消息通知页面 JSX
 */
export default function NotificationsPage() {
  const content = useIntlayer("admin-notifications");
  const { formatDate } = useAppFormatter();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const { filters, apply } = useUrlFilters("/admin/notifications", NOTIFICATION_LIST_DEFAULTS);
  const page = toNotificationPage(filters.page);
  const tab = toStatusFilter(filters.tab);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** 权限不足（FORBIDDEN）：渲染禁止访问空态而非可重试错误 */
  const [forbidden, setForbidden] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  /** 加载当前 Tab 页数据（status 筛选由 Server Action 支持） */
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    const result = await fetchNotifications(page, tab);
    if (result.ok) {
      setItems(result.data.items);
      setTotal(result.data.total);
      setUnreadCount(result.data.unreadCount);
    } else {
      setError(content.msgLoadFailed);
      setForbidden(result.code === "FORBIDDEN");
    }
    setLoading(false);
  }, [page, tab, content.msgLoadFailed]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  /** 切换 Tab：回到第一页（load 由 useEffect 随依赖变化触发） */
  const handleTabChange = (value: string) => {
    apply({ tab: value, page: "1" });
  };

  /** 翻页：夹取到 [1, totalPages] */
  const handlePageChange = (next: number) =>
    apply({ page: String(Math.min(Math.max(1, next), totalPages)) });

  const handleMarkRead = (id: string) =>
    void runMarkRead({ id, content, reload: () => void load(), setMarking: setMarkingId });
  const handleMarkAllRead = () =>
    void runMarkAllRead({ content, reload: () => void load(), setMarking: setMarkingAll });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showNoResult = items.length === 0 && tab !== "all";

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={content.title}
        action={
          <div className="flex items-center gap-2">
            <SendNotificationDialog onSent={() => void load()} />
            {renderMarkAllButton({
              markingAll,
              unreadCount,
              content,
              onMarkAll: handleMarkAllRead,
            })}
          </div>
        }
      />
      <Tabs value={tab} onValueChange={handleTabChange}>
        {renderTabsList(unreadCount, content)}
        <TabsContent value={tab}>
          {renderNotificationCard({
            items,
            loading,
            error,
            forbidden,
            showNoResult,
            markingId,
            content,
            formatDate,
            onRetry: () => void load(),
            onMarkRead: handleMarkRead,
          })}
        </TabsContent>
      </Tabs>
      <ListPagination
        variant="simple"
        page={page}
        totalPages={totalPages}
        onPageChange={handlePageChange}
        hidden={loading || items.length === 0}
      />
    </div>
  );
}
