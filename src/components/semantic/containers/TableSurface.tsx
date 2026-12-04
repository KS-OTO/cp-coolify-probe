"use client";

import type { ReactNode } from "react";

/**
 * TableSurface 组件属性。
 */
export interface TableSurfaceProps {
  /** 子内容（通常是 Table 组件） */
  children?: ReactNode;
  /** 工具栏区域（筛选栏、操作按钮等） */
  toolbar?: ReactNode;
}

/**
 * 表格专用容器组件（shadcn 体系）。
 *
 * 在表格上方提供可选的工具栏区域，用于放置筛选栏、搜索框、操作按钮等。
 * 极简设计——无额外背景、内边距或边框，直接铺在布局上。
 *
 * @param props - 组件属性
 * @returns JSX 元素
 *
 * @example
 * ```tsx
 * <TableSurface toolbar={<FilterBar />}>
 *   <Table columns={columns} dataSource={data} />
 * </TableSurface>
 * ```
 */
export default function TableSurface({ children, toolbar }: TableSurfaceProps) {
  return (
    <div className="space-y-4">
      {toolbar ? <div className="flex flex-wrap items-center gap-2">{toolbar}</div> : null}
      {children}
    </div>
  );
}
