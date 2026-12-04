"use client";

import type { ReactNode } from "react";
/**
 * 内容运营模块公共层（issue #37 去重复：Banner / 公告）。
 *
 * 收纳两套内容管理界面（列表页 + 表单 Sheet）共用的结构：
 * - 列表侧：分页取数兜底、角色选项读取、状态 / 展示窗口 / 操作列定义、
 *   四态列表区、筛选工具栏、分页条、删除确认弹窗、页头与列表卡片；
 * - 表单侧：Sheet 外壳与全宽保存按钮、标题字段、消费范围字段组、
 *   消费窗口字段组、启停开关；
 * - 行操作（启停 / 删除）与保存进行态两个公共 hook。
 *
 * 分工：内容模块专属文案（列名 / 状态标签 / 表单字段名）由页面传入（字典在页面侧读取）；
 * `admin-pages` 通用文案（搜索 / 全部 / 重置 / 取消 / 保存 / 查询失败）在本层读取，
 * 避免各页重复声明同一份 labels 字面量。表格壳、列定义类型与写操作兜底来自
 * `@/components/admin/list-layout`，消费范围字段组来自
 * `@/components/content/consumption-scope-fields`，本层不重复实现二者职责。
 */
import { useState } from "react";

import { useIntlayer } from "next-intlayer";

import {
  ConfirmDialog,
  ListPagination,
  ListTable,
  RowActions,
  type ListColumn,
  type RowAction,
} from "@/components/admin/list-layout";
import type { ContentRowActions } from "@/components/content/admin-content-row-actions";
import { DisplayStatusTag, type DisplayStatus } from "@/components/content/display-status-tag";
import EmptyState from "@/components/semantic/EmptyState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { contractInput } from "@/lib/contract/input";
import type { UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { asRecord } from "@/lib/json";
import { displayText } from "@/lib/text";

/** 内容列表每页条数（Server Action 分页参数） */
export const CONTENT_PAGE_SIZE = 20;

/** 内容状态筛选值（四态 + 全部） */
export type StatusFilter = "all" | DisplayStatus;

/** 一页内容数据 */
export interface ContentPageData<T> {
  /** 当前页数据 */
  items: T[];
  /** 总条数 */
  total: number;
}

/** Server Action 返回结构（仅供取数与选项兜底判定成败） */
export interface ContentActionResult {
  /** 是否成功 */
  ok: boolean;
  /** 成功数据 */
  data?: unknown;
  /** 失败信息 */
  error?: { code?: string; message?: string } | null;
}

/** 可消费角色选项 */
export interface RoleOption {
  /** 角色名（roles.name，消费判定按名称匹配） */
  name: string;
  /** 展示文案（禁用角色带后缀标识） */
  label: string;
}

/** 内容列表取数结果（成功取数据，失败取错误文案与错误码） */
export interface ContentQueryResult<T> {
  /** 一页数据（失败为 null） */
  data: ContentPageData<T> | null;
  /** 错误文案（成功为 null） */
  error: string | null;
  /** 错误码（成功为 null；页面据此区分 FORBIDDEN 与可重试故障） */
  errorCode: string | null;
}

/**
 * 内容列表分页取数：失败取服务端 message（缺省兜底文案），传输 / 鉴权异常同样收敛为
 * 错误文案而非抛出，由调用方渲染成持久错误态，不伪装成空列表。
 *
 * @param run - Server Action 调用
 * @param failureText - 兜底失败文案
 * @returns 一页数据或错误文案
 */
export async function runContentQuery<T>(
  run: () => Promise<ContentActionResult>,
  failureText: string,
): Promise<ContentQueryResult<T>> {
  try {
    const res = await run();
    if (res.ok && res.data)
      return {
        data: contractInput<ContentPageData<T>>(res.data),
        error: null,
        errorCode: null,
      };
    return {
      data: null,
      error: res.error?.message ?? failureText,
      errorCode: res.error?.code ?? null,
    };
  } catch {
    return { data: null, error: failureText, errorCode: null };
  }
}

/**
 * 下拉数据源结果 → 选项数组（失败 / 无数据回落空数组，保持下拉为空）。
 *
 * @param result - Server Action 返回
 * @returns 选项数组
 */
export function readOptions<T>(result: ContentActionResult): T[] {
  return result.ok && result.data ? contractInput<T[]>(result.data) : [];
}

/**
 * 系统角色列表 → 可消费角色选项。
 *
 * 禁用角色仍可作为可消费角色，仅追加后缀标识（消费判定按角色名匹配）。
 *
 * @param result - `adminListRoles` 返回
 * @param disabledSuffix - 禁用角色后缀标识
 * @returns 角色选项
 */
export function toRoleOptions(result: ContentActionResult, disabledSuffix: string): RoleOption[] {
  return readOptions<{ name: string; enabled: boolean }>(result).map((role) => ({
    name: role.name,
    label: role.enabled ? role.name : `${role.name}${disabledSuffix}`,
  }));
}

/** 列表取数失败兜底文案（`admin-pages.queryFailed`） */
export function useQueryFailedText(): string {
  const shared = useIntlayer("admin-pages");
  return displayText(shared["admin-pages.queryFailed"] ?? "查询失败");
}

/**
 * 状态文案：字典 key 由状态值首字母大写拼接（statusActive / statusUpcoming …），
 * 字典缺该 key 时回落原始状态值，避免展示空白。
 *
 * @param content - 内容模块字典（admin-announcements / admin-banners）
 * @param status - 派生展示状态
 * @returns 状态文案
 */
export function contentStatusLabel(content: unknown, status: DisplayStatus): string {
  const key = `status${status.charAt(0).toUpperCase()}${status.slice(1)}`;
  return displayText(asRecord(content)[key] ?? status);
}

/** 内容行最小结构（列定义所需字段） */
export interface ContentRowBase {
  id: string;
  isActive: boolean;
  /** 派生展示状态 */
  status: DisplayStatus;
  startsAt: string | null;
  endsAt: string | null;
}

/** 状态列参数 */
export interface ContentStatusColumnOptions {
  /** 表头文案 */
  header: ReactNode;
  /** 内容模块字典（状态标签文案来源） */
  content: unknown;
}

/**
 * 状态列（派生状态标签 + 字典文案）。
 *
 * @param options - 列参数
 * @returns 状态列定义
 */
export function contentStatusColumn<T extends ContentRowBase>({
  header,
  content,
}: ContentStatusColumnOptions): ListColumn<T> {
  return {
    key: "status",
    header,
    render: (row) => (
      <DisplayStatusTag status={row.status} label={contentStatusLabel(content, row.status)} />
    ),
  };
}

/**
 * 展示窗口列（起止时间按应用时区格式化，缺失端以 ∞ 表示）。
 *
 * @param header - 表头文案
 * @param formatDate - 应用时区日期格式化器
 * @returns 展示窗口列定义
 */
export function contentWindowColumn<T extends ContentRowBase>(
  header: ReactNode,
  formatDate: UseAppFormatter["formatDate"],
): ListColumn<T> {
  return {
    key: "window",
    header,
    cellClassName: "text-xs text-muted-foreground",
    render: (row) => (
      <>
        {row.startsAt ? formatDate(new Date(row.startsAt)) : "∞"}
        {" ~ "}
        {row.endsAt ? formatDate(new Date(row.endsAt)) : "∞"}
      </>
    ),
  };
}

/**
 * 行操作列（右对齐按钮组，编辑 / 启停 / 删除由各页声明）。
 *
 * @param header - 表头文案
 * @param buildActions - 行 → 操作项
 * @returns 操作列定义
 */
export function contentActionsColumn<T>(
  header: ReactNode,
  buildActions: (row: T) => RowAction[],
): ListColumn<T> {
  return {
    key: "actions",
    header,
    align: "right",
    render: (row) => <RowActions actions={buildActions(row)} />,
  };
}

/** 内容行操作文案（编辑 / 启停 / 删除）。 */
export interface ContentActionLabels {
  actionsEdit: ReactNode;
  actionsEnable: ReactNode;
  actionsDisable: ReactNode;
  actionsDelete: ReactNode;
}

/**
 * 标准内容行操作（编辑 / 启停 / 删除）。
 *
 * @param item - 行数据
 * @param labels - 操作文案
 * @param onEdit - 编辑回调
 * @param rowActions - 启停/删除状态机
 * @returns 操作项数组
 */
export function contentRowActionItems<T extends { isActive: boolean }>(
  item: T,
  labels: ContentActionLabels,
  onEdit: (item: T) => void,
  rowActions: Pick<ContentRowActions<T>, "toggleRow" | "requestDelete">,
): RowAction[] {
  return [
    { key: "edit", label: labels.actionsEdit, variant: "ghost", onClick: () => onEdit(item) },
    {
      key: "toggle",
      label: item.isActive ? labels.actionsDisable : labels.actionsEnable,
      variant: "ghost",
      onClick: () => rowActions.toggleRow(item),
    },
    {
      key: "delete",
      label: labels.actionsDelete,
      variant: "ghost",
      onClick: () => rowActions.requestDelete(item),
    },
  ];
}

/** 内容页页头属性 */
export interface ContentPageHeaderProps {
  /** 页面标题 */
  title: ReactNode;
  /** 标题下描述 */
  description: ReactNode;
  /** 右侧主操作文案（如「新增公告」） */
  actionLabel: ReactNode;
  /** 主操作回调 */
  onAction: () => void;
}

/**
 * 内容页页头：标题 + 描述 + 右侧主操作按钮。
 *
 * @param props - 组件属性
 * @returns 页头 JSX
 */
export function ContentPageHeader({
  title,
  description,
  actionLabel,
  onAction,
}: ContentPageHeaderProps): ReactNode {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Button onClick={onAction}>{actionLabel}</Button>
    </div>
  );
}

/** 内容列表卡片属性 */
export interface ContentListCardProps {
  /** 卡片标题 */
  title: ReactNode;
  /** 卡片描述 */
  description: ReactNode;
  /** 筛选 / 列表 / 分页内容 */
  children: ReactNode;
}

/**
 * 内容列表卡片（标题 + 描述 + 内容区）。
 *
 * @param props - 组件属性
 * @returns 卡片 JSX
 */
export function ContentListCard({ title, description, children }: ContentListCardProps): ReactNode {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

/** 四态列表区属性 */
export interface ContentListAreaProps {
  /** 是否加载中（骨架屏） */
  loading: boolean;
  /** 错误文案（null 表示无错误） */
  error: string | null;
  /** 数据是否为空（空态） */
  isEmpty: boolean;
  /** 重新加载当前页（传入即渲染错误态「重试」按钮） */
  onRetry?: () => void;
  /** 错误态形态：`forbidden` 渲染禁止访问空态（无重试） */
  errorType?: "error" | "forbidden";
  /** 数据态内容（通常为表格） */
  children: ReactNode;
}

/**
 * 内容列表四态区：加载骨架屏 / 失败错误态（可重试）/ 空态 / 数据。
 *
 * @param props - 组件属性
 * @returns 列表区 JSX
 */
export function ContentListArea({
  loading,
  error,
  isEmpty,
  onRetry,
  errorType,
  children,
}: ContentListAreaProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  if (loading) return <Skeleton className="h-48 w-full" />;
  if (error) {
    if (errorType === "forbidden") return <EmptyState type="forbidden" fullscreen={false} />;
    return (
      <EmptyState
        type="error"
        fullscreen={false}
        description={error}
        action={
          onRetry ? (
            <Button variant="outline" size="sm" onClick={onRetry}>
              {shared["admin-pages.retry"]}
            </Button>
          ) : null
        }
      />
    );
  }
  if (isEmpty) return <EmptyState type="empty" fullscreen={false} />;
  return children;
}

/** 内容表单开合状态（新增 / 编辑共用）。 */
export function useContentFormState<T>() {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<T | null>(null);
  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (item: T) => {
    setEditing(item);
    setFormOpen(true);
  };
  return { formOpen, setFormOpen, editing, openCreate, openEdit };
}

/** 内容页通用文案（公告/Banner 同名字段）。 */
export interface ContentCommonLabels {
  columnsTitle: ReactNode;
  columnsStatus: ReactNode;
  columnsWindow: ReactNode;
  columnsActions: ReactNode;
  actionsEdit: ReactNode;
  actionsEnable: ReactNode;
  actionsDisable: ReactNode;
  actionsDelete: ReactNode;
  deleteConfirm: ReactNode;
  toggled: ReactNode;
  deleted: ReactNode;
  statusActive: ReactNode;
  statusUpcoming: ReactNode;
  statusExpired: ReactNode;
  statusInactive: ReactNode;
  formRoleDisabled: ReactNode;
}

/** 删除确认弹窗（公告/Banner 共用）。 */
export function ContentDeleteConfirmDialog({
  content,
  rowActions,
}: {
  content: { actionsDelete: ReactNode; deleteConfirm: ReactNode };
  rowActions: Pick<
    ContentRowActions<unknown>,
    "deleteTarget" | "deleting" | "cancelDelete" | "confirmDelete"
  >;
}): ReactNode {
  return (
    <ConfirmDialog
      open={Boolean(rowActions.deleteTarget)}
      title={content.actionsDelete}
      description={content.deleteConfirm}
      confirmLabel={content.actionsDelete}
      busy={rowActions.deleting}
      onCancel={rowActions.cancelDelete}
      onConfirm={rowActions.confirmDelete}
    />
  );
}

/** 内容管理列表页共享骨架属性。 */
export interface ContentAdminListPageProps<T> {
  content: {
    title: ReactNode;
    description: ReactNode;
    add: ReactNode;
    actionsDelete: ReactNode;
    deleteConfirm: ReactNode;
  };
  list: {
    loading: boolean;
    error: string | null;
    errorType: "error" | "forbidden";
    items: T[];
    reload: () => void;
    page: number;
    totalPages: number;
    onPageChange: (next: number) => void;
  };
  filters: ReactNode;
  columns: Array<ListColumn<T>>;
  rowKey: (row: T) => string;
  onAction: () => void;
  children?: ReactNode;
}

/**
 * 内容管理列表页骨架：页头 + 筛选 + 四态列表 + 分页 + 页面级弹层。
 *
 * @param props - 组件属性
 * @returns 页面骨架 JSX
 */
export function ContentAdminListPage<T>({
  content,
  list,
  filters,
  columns,
  rowKey,
  onAction,
  children,
}: ContentAdminListPageProps<T>): ReactNode {
  return (
    <div className="flex flex-col gap-6">
      <ContentPageHeader
        title={content.title}
        description={content.description}
        actionLabel={content.add}
        onAction={onAction}
      />
      <ContentListCard title={content.title} description={content.description}>
        {filters}
        <ContentListArea
          loading={list.loading}
          error={list.error}
          errorType={list.errorType}
          isEmpty={list.items.length === 0}
          onRetry={list.reload}
        >
          <ListTable columns={columns} rows={list.items} rowKey={rowKey} />
        </ContentListArea>
        <ListPagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.onPageChange}
        />
      </ContentListCard>
      {children}
    </div>
  );
}

/** 状态筛选选项文案（admin-announcements / admin-banners 同名键） */
export interface ContentStatusLabels {
  statusActive: ReactNode;
  statusUpcoming: ReactNode;
  statusExpired: ReactNode;
  statusInactive: ReactNode;
}

/** 筛选工具栏属性 */
export interface ContentFilterBarProps {
  /** 搜索草稿值（回车才提交） */
  searchDraft: string;
  /** 搜索草稿变更 */
  onSearchDraftChange: (next: string) => void;
  /** 提交搜索（值已 trim） */
  onSubmitSearch: (value: string) => void;
  /** 当前状态筛选值 */
  status: StatusFilter;
  /** 状态筛选变更 */
  onStatusChange: (next: string) => void;
  /** 状态选项文案（页面字典） */
  statusLabels: ContentStatusLabels;
  /** 重置（清空搜索与全部筛选并回到第 1 页） */
  onReset: () => void;
  /** 状态筛选触发器宽度类名（缺省 `w-40`） */
  statusTriggerClassName?: string;
  /** 各页特有筛选控件（渠道 / 运营位等），追加在状态筛选之后 */
  children?: ReactNode;
}

/**
 * 内容筛选工具栏：搜索框 + 状态筛选 +（各页特有筛选）+ 重置。
 *
 * 搜索框回车提交并 trim；IME 组合期间回车不提交（中文输入法误提交——react-doctor）。
 *
 * @param props - 组件属性
 * @returns 工具栏 JSX
 */
export function ContentFilterBar({
  searchDraft,
  onSearchDraftChange,
  onSubmitSearch,
  status,
  onStatusChange,
  statusLabels,
  onReset,
  statusTriggerClassName = "w-40",
  children,
}: ContentFilterBarProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  const allLabel = shared["admin-pages.all"] ?? "全部";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        placeholder={shared["admin-pages.search"] ?? "搜索"}
        value={searchDraft}
        onChange={(e) => onSearchDraftChange(e.target.value)}
        onKeyDown={(e) => {
          // IME 组合期间 Enter 不触发搜索（中文输入法误提交——react-doctor）
          if (e.key === "Enter" && !e.nativeEvent.isComposing) onSubmitSearch(searchDraft.trim());
        }}
        className="w-56"
      />
      <Select value={status} onValueChange={onStatusChange}>
        <SelectTrigger className={statusTriggerClassName}>
          <SelectValue placeholder={allLabel} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          <SelectItem value="active">{statusLabels.statusActive}</SelectItem>
          <SelectItem value="upcoming">{statusLabels.statusUpcoming}</SelectItem>
          <SelectItem value="expired">{statusLabels.statusExpired}</SelectItem>
          <SelectItem value="inactive">{statusLabels.statusInactive}</SelectItem>
        </SelectContent>
      </Select>
      {children}
      <Button variant="outline" onClick={onReset}>
        {shared["admin-pages.reset"] ?? "重置"}
      </Button>
    </div>
  );
}

export { useContentRowActions, type ContentRowActions } from "./admin-content-row-actions";
export {
  ContentActiveField,
  ContentFormSheet,
  ContentScopeField,
  ContentTitleField,
  ContentVisibilityFields,
  ContentWindowFields,
  useContentFormSave,
} from "./admin-content-form";
