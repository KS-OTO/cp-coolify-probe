"use client";

import Link from "next/link";
/**
 * Admin 列表页公共层（issue #37 去重复）：页头、筛选工具栏、分页条、行内操作区与危险操作确认弹窗。
 * 表格壳 `ListTable` 已拆到 `./list-table`，由本文件透出；文案读 `admin-pages` 字典。
 */
import type { ReactNode } from "react";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { displayText } from "@/lib/text";
import { toastError } from "@/lib/ui/toast-error";

/** 分页页码序列（含省略号）：≤7 页返回完整序列，否则 `1 … cur-1 cur cur+1 … total`。 */
export function getPageNumbers(current: number, totalPages: number): (number | "…")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const seen: Record<number, boolean> = {};
  const result: (number | "…")[] = [];
  const push = (p: number) => {
    if (p < 1 || p > totalPages || seen[p]) return;
    seen[p] = true;
    const prev = result[result.length - 1];
    if (typeof prev === "number" && p - prev > 1) result.push("…");
    result.push(p);
  };
  push(1);
  push(current - 1);
  push(current);
  push(current + 1);
  push(totalPages);
  return result;
}

/** 页头属性：标题 + 可选描述 + 可选右侧操作。 */
export interface AdminPageHeaderProps {
  title: ReactNode;
  /** 标题下的描述文案 */
  description?: ReactNode;
  /** 右侧操作区（如"新增"按钮） */
  action?: ReactNode;
}

/**
 * 列表页页头：标题 +（可选）描述 +（可选）右侧操作。
 *
 * @param props - 组件属性
 */
export function AdminPageHeader({ title, description, action }: AdminPageHeaderProps): ReactNode {
  return (
    <div className="flex items-center justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** 列表卡片属性：内容 + 可选 CardContent 附加类名。 */
export interface ListCardProps {
  /** 卡片内容 */
  children: ReactNode;
  /** CardContent 附加类名 */
  className?: string;
}

/**
 * 列表卡片容器（Card + CardContent 单一来源，默认 pt-6）。
 *
 * @param props - 组件属性
 */
export function ListCard({ children, className }: ListCardProps): ReactNode {
  return (
    <Card>
      <CardContent className={className ? `pt-6 ${className}` : "pt-6"}>{children}</CardContent>
    </Card>
  );
}

/** 列表工具栏属性：筛选子节点 + 可选搜索框 + 可选重置。 */
export interface ListToolbarProps {
  /** 筛选控件（Select / 自定义筛选器等） */
  children: ReactNode;
  /** 搜索框当前值（与 onSearchChange/onSubmitSearch 齐备才渲染搜索框） */
  searchValue?: string;
  /** 搜索框占位文案 */
  searchPlaceholder?: string;
  /** 搜索框输入回调 */
  onSearchChange?: (next: string) => void;
  /** 搜索提交回调（回车或点击搜索按钮） */
  onSubmitSearch?: () => void;
  /** 重置回调；提供时渲染"重置"按钮 */
  onReset?: () => void;
}

/**
 * 列表工具栏：搜索框 + 筛选区 + 重置按钮。
 *
 * 搜索框仅在 `searchValue`/`onSearchChange`/`onSubmitSearch` 同时提供时渲染；
 * 重置按钮仅在提供 `onReset` 时渲染。
 *
 * @param props - 组件属性
 */
export function ListToolbar({
  children,
  searchValue,
  searchPlaceholder,
  onSearchChange,
  onSubmitSearch,
  onReset,
}: ListToolbarProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  const searchEnabled = searchValue !== undefined && onSearchChange && onSubmitSearch;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      {searchEnabled ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch();
          }}
          className="flex w-full max-w-sm items-center gap-2"
        >
          <Input
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={shared["admin-pages.search"]}
            className="flex-1"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon"
            aria-label={shared["admin-pages.search"]}
          >
            <Search className="size-4" aria-hidden="true" />
          </Button>
        </form>
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        {children}
        {onReset ? (
          <Button type="button" variant="outline" onClick={onReset}>
            {shared["admin-pages.reset"]}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export { ListTable, type ListColumn } from "./list-table";

/** 行内操作项：按钮或链接（href）+ 可选形态/危险色/禁用。 */
export interface RowAction {
  /** 操作唯一 key（React key） */
  key: string;
  /** 按钮文案 */
  label: ReactNode;
  /** 按钮点击回调（提供 `href` 时走链接形态，无需传入） */
  onClick?: () => void;
  /** 真实导航目标（本地化后路径）：渲染 `<Button asChild><Link/></Button>`，可中键新标签 */
  href?: string;
  /** `link`：表格链接样式（默认）；`ghost`：幽灵按钮 */
  variant?: "link" | "ghost";
  /** 危险操作（删除 / 禁用）→ destructive 文本色 */
  destructive?: boolean;
  /** 禁用（如操作进行中） */
  disabled?: boolean;
}

/** 行内操作区属性。 */
export interface RowActionsProps {
  /** 操作项列表 */
  actions: RowAction[];
}

/** 行按钮形态：ghost / link（默认）。 */
function rowActionVariant(action: RowAction): "link" | "ghost" {
  return action.variant === "ghost" ? "ghost" : "link";
}

/** 行按钮类名：ghost 形态仅危险操作着色，link 形态统一 px-1 内边距。 */
function rowActionClass(action: RowAction): string | undefined {
  if (action.variant === "ghost") {
    return action.destructive ? "text-destructive hover:text-destructive" : undefined;
  }
  return action.destructive ? "px-1 text-destructive" : "px-1";
}

/**
 * 行内操作区（编辑 / 删除 / 启停等）：右对齐按钮组。
 *
 * 提供 `href` 的操作渲染为 `Button asChild` + `Link`（真实导航，可中键新标签），
 * 其余渲染为普通按钮。
 *
 * @param props - 组件属性
 */
export function RowActions({ actions }: RowActionsProps): ReactNode {
  return (
    <div className="flex items-center justify-end gap-1">
      {actions.map((action) =>
        action.href ? (
          <Button
            key={action.key}
            variant={rowActionVariant(action)}
            size="sm"
            className={rowActionClass(action)}
            asChild
            disabled={action.disabled}
          >
            <Link href={action.href}>{action.label}</Link>
          </Button>
        ) : (
          <Button
            key={action.key}
            variant={rowActionVariant(action)}
            size="sm"
            className={rowActionClass(action)}
            disabled={action.disabled}
            onClick={action.onClick}
          >
            {action.label}
          </Button>
        ),
      )}
    </div>
  );
}

/** 分页条属性。 */
export interface ListPaginationProps {
  /** 当前页 */
  page: number;
  /** 总页数 */
  totalPages: number;
  /** 翻页回调 */
  onPageChange: (next: number) => void;
  /** `simple`：上一页/下一页 + 页码文本（默认）；`numbered`：页码序列 */
  variant?: "simple" | "numbered";
  /** true 时不渲染（加载中 / 无数据） */
  hidden?: boolean;
}

/** 分页方向按钮（上一页 / 下一页）。 */
function PaginationArrow({
  direction,
  disabled,
  onClick,
  label,
  size = "icon-sm",
}: {
  direction: "previous" | "next";
  disabled: boolean;
  onClick: () => void;
  label: ReactNode;
  size?: "icon-sm" | "sm";
}): ReactNode {
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
  return (
    <Button
      variant="outline"
      size={size}
      disabled={disabled}
      onClick={onClick}
      aria-label={displayText(label)}
    >
      <Icon className="size-4" aria-hidden="true" />
    </Button>
  );
}

/** 页码序列导航（numbered 形态）。 */
function NumberedNav({
  page,
  totalPages,
  onPageChange,
  previousLabel,
  nextLabel,
}: ListPaginationProps & { previousLabel: ReactNode; nextLabel: ReactNode }): ReactNode {
  return (
    <div className="flex items-center justify-end gap-1">
      <PaginationArrow
        direction="previous"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        label={previousLabel}
      />
      {getPageNumbers(page, totalPages).map((n, idx) =>
        n === "…" ? (
          <span key={`ellipsis-${idx.toString()}`} className="px-1 text-sm text-muted-foreground">
            …
          </span>
        ) : (
          <Button
            key={n}
            variant={n === page ? "default" : "outline"}
            size="icon-sm"
            onClick={() => onPageChange(n)}
          >
            {n}
          </Button>
        ),
      )}
      <PaginationArrow
        direction="next"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        label={nextLabel}
      />
    </div>
  );
}

/**
 * 列表分页条（上一页 / 页码 / 下一页）。
 *
 * 总页数 ≤ 1 或 `hidden` 为 true 时不渲染。
 *
 * @param props - 组件属性
 */
export function ListPagination({
  page,
  totalPages,
  onPageChange,
  variant = "simple",
  hidden = false,
}: ListPaginationProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  if (hidden || totalPages <= 1) return null;
  const previousLabel = shared["admin-pages.previousPage"];
  const nextLabel = shared["admin-pages.nextPage"];
  if (variant === "numbered") {
    return (
      <NumberedNav
        page={page}
        totalPages={totalPages}
        onPageChange={onPageChange}
        previousLabel={previousLabel}
        nextLabel={nextLabel}
      />
    );
  }
  return (
    <div className="flex items-center justify-end gap-3">
      <PaginationArrow
        direction="previous"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        label={previousLabel}
        size="sm"
      />
      <span className="text-sm text-muted-foreground">
        {page} / {totalPages}
      </span>
      <PaginationArrow
        direction="next"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        label={nextLabel}
        size="sm"
      />
    </div>
  );
}

/** 危险操作确认弹窗属性。 */
export interface ConfirmDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 标题 */
  title: ReactNode;
  /** 描述（如目标名称） */
  description?: ReactNode;
  /** 确认按钮文案 */
  confirmLabel: ReactNode;
  /** 进行中文案（缺省 `admin-pages.deleting`） */
  busyLabel?: ReactNode;
  /** 进行中：两个按钮禁用，点击确认不关弹窗 */
  busy?: boolean;
  /** 确认按钮额外禁用条件（如二次输入未匹配；与 busy 取或） */
  confirmDisabled?: boolean;
  /** 危险操作样式，默认 true */
  destructive?: boolean;
  /** 取消 / 关闭回调 */
  onCancel: () => void;
  /** 确认回调（异步进行由 busy 表达，弹窗由调用方状态关闭） */
  onConfirm: () => void;
  /** 内容区（二次确认输入等自定义内容，渲染在标题与按钮之间） */
  children?: ReactNode;
}

/**
 * 删除等危险操作确认弹窗（AlertDialog 单一来源）。
 *
 * 取消按钮与遮罩关闭均回调 `onCancel`；确认按钮阻止默认关闭，
 * 保证异步删除期间弹窗保留（成功后由调用方置空目标关闭）。
 *
 * @param props - 组件属性
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busyLabel,
  busy = false,
  confirmDisabled = false,
  destructive = true,
  onCancel,
  onConfirm,
  children,
}: ConfirmDialogProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        void (!next && onCancel());
      }}
    >
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        {children ? <div className="space-y-2">{children}</div> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} onClick={onCancel}>
            {shared["admin-pages.cancel"]}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
          >
            {busy ? (busyLabel ?? shared["admin-pages.deleting"]) : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Server Action 返回值的最小结构（仅供 {@link runListAction} 判定成败）。 */
export interface ListActionResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败信息 */
  error?: { message?: string } | null;
}

/** 列表页写操作参数。 */
export interface RunListActionOptions {
  /** 执行动作（通常为 Server Action 调用） */
  run: () => Promise<ListActionResult>;
  /** 成功提示文案 */
  successText: string;
  /** 失败兜底文案（服务端未给 message 时使用） */
  failureText: string;
  /** 成功后的副作用（关闭弹窗 / 刷新列表） */
  onSuccess?: () => void;
  /** 无论成败均执行（重置 busy 状态） */
  onSettled?: () => void;
}

/**
 * 统一执行列表页写操作：成功 toast + 副作用，失败取服务端 message 兜底。
 *
 * 传输 / 鉴权异常（Promise reject）同样收敛为失败 toast，不向上抛出，
 * 避免调用方的 busy 状态永久卡死。
 *
 * @param options - 动作参数
 * @returns 是否成功
 */
export async function runListAction(options: RunListActionOptions): Promise<boolean> {
  try {
    const res = await options.run();
    if (res.ok) {
      toast.success(options.successText);
      options.onSuccess?.();
      return true;
    }
    toastError(res.error?.message, options.failureText);
    return false;
  } catch {
    toastError(undefined, options.failureText);
    return false;
  } finally {
    options.onSettled?.();
  }
}
