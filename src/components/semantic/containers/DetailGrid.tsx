"use client";

import type { ReactNode } from "react";

import { cn } from "cn";

/**
 * DetailGrid 组件属性。
 */
export interface DetailGridProps {
  /** 子元素列表，会自动分列布局 */
  children?: ReactNode;
  /** 列数：1 或 2，默认 2 */
  columns?: 1 | 2;
}

/**
 * 详情页网格容器组件（shadcn 体系）。
 *
 * 基于 CSS Grid 实现等分列布局，适用于详情页中多个信息卡片的网格排列。
 *
 * @param props - 组件属性
 * @returns 网格布局元素
 *
 * @example
 * ```tsx
 * <DetailGrid columns={2}>
 *   <Card title="基本信息">...</Card>
 *   <Card title="联系方式">...</Card>
 * </DetailGrid>
 * ```
 */
export default function DetailGrid({ children, columns = 2 }: DetailGridProps) {
  return (
    <div className={cn("grid gap-4", columns === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1")}>
      {children}
    </div>
  );
}
