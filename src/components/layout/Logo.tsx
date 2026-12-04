"use client";

import { Boxes } from "lucide-react";

/**
 * Logo 组件属性。
 */
export interface LogoProps {
  /** 侧边栏是否折叠（折叠时仅显示图标） */
  collapsed?: boolean;
  /** 自定义品牌名，默认 "Open Template" */
  brandName?: string;
}

/**
 * 应用 Logo 组件（shadcn 体系）。
 *
 * 支持折叠状态下的紧凑显示和展开状态下的完整品牌名展示。
 * 使用 lucide 图标 + CSS 变量色（--primary），与主题系统一致。
 *
 * @param props - 组件属性
 * @returns Logo React 元素
 */
export default function Logo({ collapsed, brandName = "Open Template" }: LogoProps) {
  return (
    <div
      className={`flex h-14 items-center overflow-hidden whitespace-nowrap ${
        collapsed ? "justify-center" : "justify-start px-4"
      }`}
    >
      <Boxes className="size-6 shrink-0 text-primary" aria-hidden="true" />
      {!collapsed ? (
        <span className="ml-3 text-base font-semibold text-foreground">{brandName}</span>
      ) : null}
    </div>
  );
}
