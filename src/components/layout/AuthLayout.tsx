"use client";

import type { ReactNode } from "react";

import { Boxes } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import LanguageSwitcher from "@/components/layout/LanguageSwitcher";
import { currentYear } from "@/lib/current-year";

/**
 * 认证布局（L02，login-02/signup-02 分栏风格）。
 *
 * 左品牌区（Logo + 价值主张 + 背景装饰）+ 右表单区。
 * 认证流程专注化：隐藏全局导航，避免分心；品牌区持续传达价值主张。
 *
 * @param props - 组件属性
 * @param props.children - 认证表单内容
 * @returns 认证布局元素
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  const layout = useIntlayer("layout");
  // 版权年份：每次渲染/请求求值（模块级常量会在服务端进程内冻结）
  const copyrightYear = currentYear();

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* 左品牌区 */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-primary p-10 text-primary-foreground lg:flex">
        <div className="flex items-center gap-2">
          <Boxes className="size-6" aria-hidden="true" />
          <span className="text-lg font-semibold">Open Template</span>
        </div>
        <div className="relative z-10 space-y-4">
          <h1 className="text-3xl font-bold leading-tight">{layout["layout.auth.brandTitle"]}</h1>
          <p className="max-w-md text-sm opacity-90">{layout["layout.auth.brandSubtitle"]}</p>
        </div>
        <div className="relative z-10 flex items-center justify-between">
          <span className="text-xs opacity-70">© {copyrightYear} Open Template</span>
          <LanguageSwitcher compact />
        </div>
      </div>

      {/* 右表单区 */}
      <div className="flex flex-col items-center justify-center gap-6 p-6">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 lg:hidden">
              <Boxes className="size-6 text-primary" aria-hidden="true" />
              <span className="text-lg font-semibold">Open Template</span>
            </div>
            <div className="ml-auto lg:hidden">
              <LanguageSwitcher />
            </div>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
