"use client";

/**
 * Admin 列定义驱动表格壳（从 `list-layout.tsx` 抽出以控制单文件行数）。
 *
 * 仅负责表头/行渲染；可选整行点击与可排序表头均为增量能力，未传入时
 * 行为与旧版完全一致（无 `cursor-pointer`、无 `tabIndex`、表头不可点）。
 */
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/** 表格排序状态（列 key + 方向）。 */
export interface ListSortState {
  /** 排序列 key */
  key: string;
  /** 方向 */
  order: "asc" | "desc";
}

/** 表格列定义：key + 表头 + 单元格渲染 + 可选对齐/类名/排序。 */
export interface ListColumn<T> {
  /** 列唯一 key（React key） */
  key: string;
  /** 表头内容 */
  header: ReactNode;
  /** 单元格附加类名（截断 / 主色弱化等） */
  cellClassName?: string;
  /** 对齐方式，`right` 用于操作列 */
  align?: "left" | "right";
  /** 单元格渲染 */
  render: (row: T) => ReactNode;
  /** 是否可排序（需同时提供 `ListTable` 的 `onSortChange`） */
  sortable?: boolean;
}

/** 列定义驱动表格属性。 */
export interface ListTableProps<T> {
  /** 列定义 */
  columns: Array<ListColumn<T>>;
  /** 行数据 */
  rows: T[];
  /** 行 key 抽取 */
  rowKey: (row: T) => string;
  /** 整行点击（行内链接/按钮的点击不触发） */
  onRowClick?: (row: T) => void;
  /** 当前排序（可排序表头高亮） */
  sort?: ListSortState;
  /** 表头点击切换排序 */
  onSortChange?: (key: string) => void;
}

/** 行内交互元素：点击命中它们时不触发整行点击。 */
const INTERACTIVE_SELECTOR = "a,button,input,select,textarea,label";

/**
 * 列定义驱动的表格壳（Table + 表头 + 行）。
 *
 * @param props - 组件属性
 */
export function ListTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  sort,
  onSortChange,
}: ListTableProps<T>): ReactNode {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((col) => (
            <HeadCell key={col.key} col={col} sort={sort} onSortChange={onSortChange} />
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <BodyRow key={rowKey(row)} row={row} columns={columns} onRowClick={onRowClick} />
        ))}
      </TableBody>
    </Table>
  );
}

/** 排序方向图标：未排序显示双向箭头。 */
function SortIcon({ active, order }: { active: boolean; order: "asc" | "desc" }): ReactNode {
  if (!active) {
    return <ArrowUpDown className="size-3.5 text-muted-foreground" aria-hidden="true" />;
  }
  return order === "asc" ? (
    <ArrowUp className="size-3.5" aria-hidden="true" />
  ) : (
    <ArrowDown className="size-3.5" aria-hidden="true" />
  );
}

/** 表头单元格：可排序列渲染切换按钮并标注 `aria-sort`。 */
function HeadCell<T>({
  col,
  sort,
  onSortChange,
}: {
  col: ListColumn<T>;
  sort: ListSortState | undefined;
  onSortChange: ((key: string) => void) | undefined;
}): ReactNode {
  const active = sort?.key === col.key;
  const className = col.align === "right" ? "text-right" : undefined;
  const ariaSort =
    col.sortable && sort
      ? active
        ? sort.order === "asc"
          ? "ascending"
          : "descending"
        : "none"
      : undefined;
  if (!col.sortable || !onSortChange) {
    return (
      <TableHead className={className} aria-sort={ariaSort}>
        {col.header}
      </TableHead>
    );
  }
  return (
    <TableHead className={className} aria-sort={ariaSort}>
      <button
        type="button"
        className="inline-flex items-center gap-1 hover:text-foreground"
        onClick={() => onSortChange(col.key)}
      >
        {col.header}
        <SortIcon active={active} order={sort?.order ?? "desc"} />
      </button>
    </TableHead>
  );
}

/** 表格行：可选整行点击；行内交互元素与键盘激活独立处理。 */
function BodyRow<T>({
  row,
  columns,
  onRowClick,
}: {
  row: T;
  columns: Array<ListColumn<T>>;
  onRowClick: ((row: T) => void) | undefined;
}): ReactNode {
  const click = onRowClick
    ? (event: MouseEvent<HTMLTableRowElement>) => {
        if (event.target instanceof HTMLElement && event.target.closest(INTERACTIVE_SELECTOR))
          return;
        onRowClick(row);
      }
    : undefined;
  const keyDown = onRowClick
    ? (event: KeyboardEvent<HTMLTableRowElement>) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onRowClick(row);
      }
    : undefined;
  return (
    <TableRow
      className={onRowClick ? "cursor-pointer" : undefined}
      tabIndex={onRowClick ? 0 : undefined}
      onClick={click}
      onKeyDown={keyDown}
    >
      {columns.map((col) => (
        <TableCell key={col.key} className={cellClass(col)}>
          {col.render(row)}
        </TableCell>
      ))}
    </TableRow>
  );
}

/** 单元格最终类名：右对齐操作列叠加 text-right。 */
function cellClass<T>(col: ListColumn<T>): string | undefined {
  if (col.align !== "right") return col.cellClassName;
  return col.cellClassName ? `text-right ${col.cellClassName}` : "text-right";
}
