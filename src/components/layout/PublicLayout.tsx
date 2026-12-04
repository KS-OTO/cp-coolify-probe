"use client";

import type { ReactNode } from "react";

import PublicFooter from "./PublicFooter";
import PublicHeader from "./PublicHeader";

/**
 * PublicLayout 组件属性。
 */
export interface PublicLayoutProps {
  /** 页面子内容 */
  children?: ReactNode;
}

/**
 * 公共页面统一布局框架（L01，shadcn 体系）。
 *
 * 三部分：
 * - **Header**：PublicHeader（Logo + 导航 + 语言切换 + 官方 UserButton）
 * - **Content**：居中内容区（flex 居中 + min-height 自适应）
 * - **Footer**：PublicFooter（动态年份版权信息）
 *
 * v2.2：用户状态由 UserButton 自取会话，isAuthenticated/userName/userAvatar
 * props 移除。
 *
 * @param props - 组件属性
 * @returns 公共布局 JSX
 */
export default function PublicLayout({ children }: PublicLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      {/* flex-col（#123）：公告条/轮播/Hero 等多子元素纵向堆叠，水平 flex 行会使首页公告条与 Hero 并排 */}
      <main className="flex flex-1 flex-col items-center justify-center p-6">{children}</main>
      <PublicFooter />
    </div>
  );
}
