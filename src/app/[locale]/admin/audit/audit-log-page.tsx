"use client";

/**
 * 审计日志页公共层（A09 操作日志 / A10 登录日志去重复）。
 *
 * 收纳两页共用的结构：页头、筛选工具栏、四态列表卡片（加载 / 失败可重试 / 暂无数据 /
 * 筛选无结果）与分页条，以及分页取数兜底、筛选字段与日志时间列的单一来源。
 *
 * 页面差异留在各自 page.tsx：列定义、客户端筛选谓词与筛选下拉选项（字典不同）。
 */

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { DetailDrawer, type DetailGroup } from "@/components/admin/detail-drawer";
import {
  AdminPageHeader,
  ListCard,
  ListPagination,
  ListTable,
  ListToolbar,
  type ListColumn,
} from "@/components/admin/list-layout";
import { UserFilterInput } from "@/components/admin/user-filter-input";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { contractInput } from "@/lib/contract/input";
import type { UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { useUrlFilters } from "@/lib/ui/use-url-filters";

/** 审计日志每页条数（Server Action 分页参数） */
export const AUDIT_PAGE_SIZE = 20;

/** 列表 URL 参数缺省值（键集合即白名单） */
export const AUDIT_LIST_DEFAULTS = { page: "1", userId: "" } as const;

/** URL 页码 → 正整数（非法值回落第 1 页） */
function toAuditPage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** 一页审计日志数据 */
export interface AuditPageData<T> {
  /** 当前页数据 */
  items: T[];
  /** 总条数 */
  total: number;
  /** 词表下拉数据源（操作日志：库内实际出现的操作类型；登录日志不返回） */
  distinctTypes?: string[];
  /** 权限不足（渲染禁止访问空态，不提示重试） */
  forbidden?: boolean;
}

/** Server Action 列表返回值（仅供 {@link fetchAuditPage} 判定成败） */
interface AuditListResult {
  ok: boolean;
  data?: unknown;
  error?: { code?: string; message?: string } | null;
}

/**
 * 审计日志分页取数：失败时提示服务端 message（缺省用兜底文案）并返回 null。
 *
 * 传输 / 鉴权异常同样收敛为 null，由调用方转成持久错误态，不伪装成空数据。
 *
 * @param run - Server Action 调用
 * @param failureText - 兜底失败文案
 * @returns 一页数据；失败为 null
 */
export async function fetchAuditPage<T>(
  run: () => Promise<AuditListResult>,
  failureText: string,
): Promise<AuditPageData<T> | null> {
  try {
    const res = await run();
    if (res.ok) return contractInput<AuditPageData<T>>(res.data);
    if (res.error?.code === "FORBIDDEN") return { items: [], total: 0, forbidden: true };

    toast.error(res.error?.message ?? failureText);
    return null;
  } catch {
    toast.error(failureText);
    return null;
  }
}

/** 筛选下拉选项 */
export interface FilterOption {
  /** 选项值 */
  value: string;
  /** 选项文案 */
  label: ReactNode;
}

/** 筛选下拉字段属性 */
export interface FilterSelectProps {
  /** 字段标签 */
  label: ReactNode;
  /** 当前值 */
  value: string;
  /** 变更回调 */
  onChange: (next: string) => void;
  /** 选项列表 */
  options: FilterOption[];
  /** 触发器宽度类名 */
  triggerClassName: string;
}

/**
 * 筛选下拉字段（标签 + Select），选项与宽度由各页提供。
 *
 * @param props - 组件属性
 */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  triggerClassName,
}: FilterSelectProps): ReactNode {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className={triggerClassName}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** 用户筛选字段属性 */
export interface UserFilterFieldProps {
  /** 字段 id */
  id: string;
  /** 字段标签（同时作为选择器占位文案；纯文本，intlayer 节点须经 String() 传入） */
  label: string;
  /** 当前 userId（"" = 全部） */
  value: string;
  /** 变更回调 */
  onChange: (next: string) => void;
}

/**
 * 用户筛选字段（标签 + {@link UserFilterInput}，#125 起为自由输入）。
 *
 * @param props - 组件属性
 */
export function UserFilterField({ id, label, value, onChange }: UserFilterFieldProps): ReactNode {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {/* #125：无界用户集合筛选必须用自由输入（前 100 位下拉随规模失效） */}
      <UserFilterInput id={id} value={value} onChange={onChange} placeholder={label} />
    </div>
  );
}

/**
 * 日志时间列（应用时区，medium 日期 + short 时间）。
 *
 * @param header - 表头文案
 * @param formatDate - 应用时区日期格式化器
 * @returns 时间列定义
 */
export function timeColumn<T extends { createdAt: string }>(
  header: ReactNode,
  formatDate: UseAppFormatter["formatDate"],
): ListColumn<T> {
  return {
    key: "time",
    header,
    cellClassName: "text-sm text-muted-foreground",
    render: (row) =>
      formatDate(new Date(row.createdAt), { dateStyle: "medium", timeStyle: "short" }),
  };
}

/**
 * 审计日志详情抽屉（#126：行内「详情」打开，展示表格外完整字段）。
 *
 * 数据直接取当前行——列表查询已投影全部列（与 audit.get 单条同源同形），
 * 无需额外请求。排版与会话/滚动/空值占位统一委托 {@link DetailDrawer}。
 *
 * @param props - 组件属性
 * @returns 详情抽屉 JSX
 */
export function AuditDetailDrawer<T>({
  open,
  onOpenChange,
  item,
  groups,
}: {
  /** 抽屉开合 */
  open: boolean;
  /** 开合回调 */
  onOpenChange: (open: boolean) => void;
  /** 当前详情行（null 不渲染字段体） */
  item: T | null;
  /** 字段分组（label + 值渲染） */
  groups: Array<DetailGroup<T>>;
}): ReactNode {
  const shared = useIntlayer("admin-pages");
  return (
    <DetailDrawer<T>
      open={open}
      onOpenChange={onOpenChange}
      title={shared["admin-pages.detail"]}
      groups={groups}
      item={item}
    />
  );
}

/** 审计日志页外壳属性 */
export interface AuditLogPageProps<T> {
  /** 页头标题 */
  title: ReactNode;
  /** 列定义 */
  columns: Array<ListColumn<T>>;
  /** 行 key 抽取 */
  rowKey: (row: T) => string;
  /** 服务端分页取数（userId 为空串表示不按用户过滤） */
  fetchPage: (page: number, userId: string) => Promise<AuditPageData<T> | null>;
  /** 工具栏筛选控件（取用服务端 userId 筛选值、变更回调与最新页数据——下拉词表用） */
  renderFilters: (filter: {
    userId: string;
    onUserChange: (next: string) => void;
    data: AuditPageData<T> | null;
  }) => ReactNode;
  /** 客户端筛选谓词（服务端 userId 之外的行级筛选） */
  match: (row: T) => boolean;
  /** 客户端筛选是否激活（区分「暂无数据」与「筛选无结果」） */
  matchActive: boolean;
  /** 页面路径（页码与用户筛选写回 URL；缺省 /admin/audit） */
  basePath?: string;
}

/** 审计日志取数状态 */
interface AuditLogListState<T> {
  /** 当前页数据 */
  items: T[];
  /** 最近一次成功响应（含 distinctTypes 等页级元数据；null = 尚未成功） */
  data: AuditPageData<T> | null;
  /** 当前页 */
  page: number;
  /** 是否加载中 */
  loading: boolean;
  /** 服务端 userId 筛选值（"" = 全部） */
  userId: string;
  /** 错误文案（null 表示无错误） */
  loadError: string | null;
  /** 权限不足（渲染禁止访问空态，不提供重试） */
  forbidden: boolean;
  /** 客户端筛选后的行 */
  filtered: T[];
  /** 总页数（至少 1） */
  totalPages: number;
  /** 是否处于筛选态 */
  hasFilter: boolean;
  /** 筛选态下无命中 */
  showNoResult: boolean;
  /** 重新请求当前页 */
  reload: () => void;
  /** 用户筛选变更（回到第 1 页） */
  setUserId: (next: string) => void;
  /** 翻页（夹取到有效范围） */
  setPage: (next: number) => void;
}

/**
 * 审计日志取数状态：分页 + 服务端 userId 筛选 + 加载 / 失败 / 空 / 无结果。
 *
 * @param fetchPage - 服务端分页取数
 * @param match - 客户端筛选谓词
 * @param matchActive - 客户端筛选是否激活
 * @returns 列表状态与操作回调
 */
function useAuditLogList<T>(
  fetchPage: AuditLogPageProps<T>["fetchPage"],
  match: (row: T) => boolean,
  matchActive: boolean,
  basePath: string,
): AuditLogListState<T> {
  const shared = useIntlayer("admin-pages");
  const queryFailed = String(shared["admin-pages.queryFailed"]);

  const [items, setItems] = useState<T[]>([]);
  const [data, setData] = useState<AuditPageData<T> | null>(null);
  const [total, setTotal] = useState(0);
  const { filters, apply } = useUrlFilters(basePath, AUDIT_LIST_DEFAULTS);
  const page = toAuditPage(filters.page);
  const userId = filters.userId ?? "";
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(
    async (pageNo: number, userFilter: string) => {
      setLoading(true);
      setLoadError(null);
      setForbidden(false);
      try {
        const pageData = await fetchPage(pageNo, userFilter);
        if (pageData) {
          setData(pageData);
          setItems(pageData.items);
          setTotal(pageData.total);
          setForbidden(pageData.forbidden === true);
        } else {
          setLoadError(queryFailed);
        }
      } finally {
        setLoading(false);
      }
    },
    // oxlint-disable-next-line react/memo-dependencies -- fetchPage/queryFailed 在 try 块内被引用（oxlint 1.82 该规则对 try 控制流的引用解析缺口，误报「多余依赖」），依赖数组人工维护
    [fetchPage, queryFailed],
  );

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load(page, userId);
  }, [load, page, userId]);

  const totalPages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const filtered = items.filter(match);
  const hasFilter = userId !== "" || matchActive; // 服务端筛选或客户端谓词激活

  return {
    items,
    data,
    page,
    loading,
    userId,
    loadError,
    forbidden,
    filtered,
    totalPages,
    hasFilter,
    showNoResult: filtered.length === 0 && hasFilter,
    reload: () => void load(page, userId),
    setUserId: (next) => apply({ userId: next, page: "1" }),
    setPage: (next) => apply({ page: String(Math.min(Math.max(1, next), totalPages)) }),
  };
}

/**
 * 审计日志页外壳（页头 + 筛选工具栏 + 四态列表 + 分页条）。
 *
 * @param props - 组件属性
 */
export function AuditLogPage<T>({
  title,
  columns,
  rowKey,
  fetchPage,
  renderFilters,
  match,
  matchActive,
  basePath = "/admin/audit",
}: AuditLogPageProps<T>): ReactNode {
  const list = useAuditLogList<T>(fetchPage, match, matchActive, basePath);
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={title} />

      <ListToolbar>
        {renderFilters({ userId: list.userId, onUserChange: list.setUserId, data: list.data })}
      </ListToolbar>

      <ListCard>
        <LoadingState
          loading={list.loading}
          error={list.loadError}
          errorType={list.forbidden ? "forbidden" : "error"}
          isEmpty={list.items.length === 0 && !list.hasFilter}
          onRetry={list.reload}
          skeletonRows={6}
        >
          {list.showNoResult ? (
            <EmptyState type="no-result" fullscreen={false} />
          ) : (
            <ListTable columns={columns} rows={list.filtered} rowKey={rowKey} />
          )}
        </LoadingState>
      </ListCard>

      <ListPagination
        page={list.page}
        totalPages={list.totalPages}
        onPageChange={list.setPage}
        hidden={list.loading || list.loadError !== null || list.forbidden}
      />
    </div>
  );
}
