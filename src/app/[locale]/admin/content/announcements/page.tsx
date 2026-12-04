"use client";

import { useCallback, useEffect, useState } from "react";
/**
 * Admin 公告管理页（admin/content/announcements）。
 *
 * 用户故事：US-06~09（公告列表、启停、删除、双形态展示、消费范围）。
 *
 * 列表壳 / 列定义 / 工具栏 / 分页 / 删除确认与表单字段组统一复用内容公共层
 * `@/components/content/admin-content-atoms`；本文件只保留公告专属差异：
 * 公告列定义、内容形式与正文字段、公告取数与表单提交。
 */
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import {
  adminDeleteAnnouncement,
  adminListAnnouncements,
  adminToggleAnnouncementActive,
} from "@/actions/content";
import { adminListRoleOptions } from "@/actions/roles";
import {
  AnnouncementFormSheet,
  type AnnouncementItem,
} from "@/app/[locale]/admin/content/announcements/announcement-form-sheet";
import { type ListColumn, type RowAction } from "@/components/admin/list-layout";
import {
  CONTENT_PAGE_SIZE,
  ContentFilterBar,
  type ContentCommonLabels,
  ContentDeleteConfirmDialog,
  contentActionsColumn,
  ContentAdminListPage,
  contentRowActionItems,
  contentStatusColumn,
  contentWindowColumn,
  runContentQuery,
  toRoleOptions,
  useContentFormState,
  useContentRowActions,
  useQueryFailedText,
  type ContentRowActions,
  type RoleOption,
  type StatusFilter,
} from "@/components/content/admin-content-atoms";
import { Badge } from "@/components/ui/badge";
import { asEnum } from "@/db/rows";
import { useAppFormatter, type UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { displayText } from "@/lib/text";
import { useUrlFilters } from "@/lib/ui/use-url-filters";

/** 列表 URL 参数缺省值（键集合即白名单） */
const ANNOUNCEMENT_LIST_DEFAULTS = { page: "1", search: "", status: "all" } as const;

/** 公告状态筛选值（与 DisplayStatus 同集合） */
const ANNOUNCEMENT_STATUSES = ["inactive", "upcoming", "active", "expired"] as const;

/** URL 页码 → 正整数（非法值回落第 1 页） */
function toAnnouncementPage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** URL status → 状态筛选（非法值回落 all） */
function toAnnouncementStatus(raw: string | undefined): StatusFilter {
  return asEnum(raw ?? "", ANNOUNCEMENT_STATUSES, "all");
}

/**
 * 公告页字典字段（结构显式声明：字典键改名时此处编译期即报错）。
 */
interface AnnouncementContent extends ContentCommonLabels {
  title: ReactNode;
  description: ReactNode;
  add: ReactNode;
  columnsType: ReactNode;
  columnsPinned: ReactNode;
  contentTypeAlert: ReactNode;
  contentTypeRich: ReactNode;
}

/** 公告列表状态与操作 */
interface AnnouncementsListState {
  /** 当前页公告 */
  items: AnnouncementItem[];
  /** 当前页 */
  page: number;
  /** 总页数（至少 1） */
  totalPages: number;
  /** 是否加载中 */
  loading: boolean;
  /** 错误文案（null 表示无错误） */
  error: string | null;
  /** 错误码（`FORBIDDEN` 时渲染禁止访问空态） */
  errorCode: string | null;
  /** 搜索草稿（回车才提交） */
  searchDraft: string;
  /** 搜索草稿变更 */
  onSearchDraftChange: (next: string) => void;
  /** 提交搜索（回到第 1 页） */
  onSubmitSearch: (value: string) => void;
  /** 当前状态筛选 */
  status: StatusFilter;
  /** 状态筛选变更（回到第 1 页） */
  onStatusChange: (next: string) => void;
  /** 重置全部筛选 */
  onReset: () => void;
  /** 翻页（夹取到有效范围） */
  onPageChange: (next: number) => void;
  /** 可消费角色选项 */
  roleOptions: RoleOption[];
  /** 重新加载当前页 */
  reload: () => void;
}

/**
 * 公告列表取数状态：分页 + 关键词 / 状态筛选 + 可消费角色（系统角色列表）。
 *
 * 列表查询与角色查询并行发起；角色失败仅令选项为空（禁用角色带后缀标识），
 * 任一异常收敛为错误态而非空列表。
 *
 * @returns 列表状态与筛选 / 分页回调
 */
function useAnnouncementsList(): AnnouncementsListState {
  const content = useIntlayer("admin-announcements") as { formRoleDisabled?: unknown };
  const queryFailed = useQueryFailedText();
  const disabledSuffix = displayText(content.formRoleDisabled ?? "（已禁用）");

  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [total, setTotal] = useState(0);
  const { filters, apply } = useUrlFilters(
    "/admin/content/announcements",
    ANNOUNCEMENT_LIST_DEFAULTS,
  );
  const page = toAnnouncementPage(filters.page);
  const search = filters.search ?? "";
  const status = toAnnouncementStatus(filters.status);
  const [searchDraft, setSearchDraft] = useState(search);

  const setPage = (next: number) => apply({ page: displayText(next) });
  const setSearch = (next: string) => apply({ search: next });
  const setStatus = (next: StatusFilter) => apply({ status: next });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);

  /** 加载当前页（effect 驱动；try/catch/finally 防未捕获异常——OCR medium） */
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [listQuery, rolesResult] = await Promise.all([
        runContentQuery<AnnouncementItem>(
          () => adminListAnnouncements({ page, pageSize: CONTENT_PAGE_SIZE, search, status }),
          queryFailed,
        ),
        adminListRoleOptions(),
      ]);
      if (listQuery.data) {
        setItems(listQuery.data.items);
        setTotal(listQuery.data.total);
      }
      setError(listQuery.error);
      setErrorCode(listQuery.errorCode);
      setRoleOptions(toRoleOptions(rolesResult, disabledSuffix));
    } catch {
      setError(queryFailed);
    } finally {
      setLoading(false);
    }
  }, [page, search, status, queryFailed, disabledSuffix]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / CONTENT_PAGE_SIZE));

  return {
    items,
    page,
    totalPages,
    loading,
    error,
    errorCode,
    searchDraft,
    onSearchDraftChange: setSearchDraft,
    onSubmitSearch: (value) => {
      setSearch(value);
      setPage(1);
    },
    status,
    onStatusChange: (next) => {
      setStatus(toAnnouncementStatus(next));
      setPage(1);
    },
    onReset: () => {
      setSearchDraft("");
      setSearch("");
      setStatus("all");
      setPage(1);
    },
    onPageChange: (next) => setPage(Math.min(Math.max(1, next), totalPages)),
    roleOptions,
    reload: () => void load(),
  };
}

/** 公告列定义参数 */
interface AnnouncementColumnsOptions {
  /** admin-announcements 字典 */
  content: AnnouncementContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 打开编辑抽屉 */
  onEdit: (item: AnnouncementItem) => void;
  /** 行操作（启停 / 删除） */
  rowActions: ContentRowActions<AnnouncementItem>;
}

/**
 * 公告行内操作（编辑 / 启停 / 删除）。
 *
 * @param item - 公告行
 * @param options - 列定义参数（字典 / 编辑回调 / 行操作）
 * @returns 操作项数组
 */
function announcementRowActions(
  item: AnnouncementItem,
  options: AnnouncementColumnsOptions,
): RowAction[] {
  return contentRowActionItems(item, options.content, options.onEdit, options.rowActions);
}

/**
 * 公告列定义（6 列：标题 / 形式 / 置顶 / 状态 / 展示窗口 / 操作）。
 *
 * 状态列与展示窗口列复用内容公共层，操作列按行派生「启用 / 停用」文案。
 *
 * @param options - 列定义参数
 * @returns 列定义数组
 */
function buildAnnouncementColumns(
  options: AnnouncementColumnsOptions,
): Array<ListColumn<AnnouncementItem>> {
  const { content, formatDate } = options;
  return [
    {
      key: "title",
      header: content.columnsTitle,
      cellClassName: "max-w-[240px] truncate font-medium",
      render: (item) => item.title,
    },
    {
      key: "type",
      header: content.columnsType,
      render: (item) => (
        <Badge variant="outline" className="font-normal">
          {item.contentType === "alert" ? content.contentTypeAlert : content.contentTypeRich}
        </Badge>
      ),
    },
    {
      key: "pinned",
      header: content.columnsPinned,
      render: (item) =>
        item.isPinned ? (
          <Badge variant="secondary" className="font-normal">
            {content.columnsPinned}
          </Badge>
        ) : (
          "-"
        ),
    },
    contentStatusColumn<AnnouncementItem>({ header: content.columnsStatus, content }),
    contentWindowColumn<AnnouncementItem>(content.columnsWindow, formatDate),
    contentActionsColumn<AnnouncementItem>(content.columnsActions, (item) =>
      announcementRowActions(item, options),
    ),
  ];
}

/**
 * Admin 公告管理页（admin/content/announcements）。
 *
 * 用户故事：US-06~09（公告列表、启停、删除、双形态展示）。
 *
 * @returns 公告管理页 JSX
 */
export default function AnnouncementsPage() {
  const content = useIntlayer("admin-announcements") as AnnouncementContent;
  const { formatDate } = useAppFormatter();
  const list = useAnnouncementsList();
  const { formOpen, setFormOpen, editing, openCreate, openEdit } =
    useContentFormState<AnnouncementItem>();

  const rowActions = useContentRowActions<AnnouncementItem>({
    reload: list.reload,
    toggle: (item) => adminToggleAnnouncementActive(item.id, !item.isActive),
    remove: (item) => adminDeleteAnnouncement(item.id),
    labels: content,
  });
  const columns = buildAnnouncementColumns({
    content,
    formatDate,
    onEdit: openEdit,
    rowActions,
  });

  return (
    <ContentAdminListPage
      content={content}
      list={{ ...list, errorType: list.errorCode === "FORBIDDEN" ? "forbidden" : "error" }}
      filters={
        <ContentFilterBar
          searchDraft={list.searchDraft}
          onSearchDraftChange={list.onSearchDraftChange}
          onSubmitSearch={list.onSubmitSearch}
          status={list.status}
          onStatusChange={list.onStatusChange}
          statusLabels={content}
          onReset={list.onReset}
        />
      }
      columns={columns}
      rowKey={(row) => row.id}
      onAction={openCreate}
    >
      <AnnouncementFormSheet
        key={formOpen ? (editing?.id ?? "new") : "closed"}
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        roleOptions={list.roleOptions}
        onSaved={list.reload}
      />
      <ContentDeleteConfirmDialog content={content} rowActions={rowActions} />
    </ContentAdminListPage>
  );
}
