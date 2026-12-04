"use client";

import Link from "next/link";
import { useEffect } from "react";

import { getLocalizedUrl } from "intlayer";
import { useIntlayer, useLocale } from "next-intlayer";

// 2026-08-17 体验审查：root error 不在 [locale]/layout 内，
// 需显式引入全局 CSS（此前 500 页纯文字无样式）
import "@/app/globals.css";
import { ErrorState } from "@/components/layout/ErrorState";
import { Button } from "@/components/ui/button";
import { jsonObject } from "@/lib/json";

/**
 * 根级错误边界（Client Component，shadcn 体系，2026-08 错误页状态族重构）。
 *
 * 触发场景：任意子页面 / 子布局抛出的未捕获错误（500 状态族）。
 * - reset 按钮触发 Next.js 重新渲染该路由段（主操作）
 * - 返回首页（次操作，经 useLocale 生成本地化链接）
 * - 客户端 useEffect 上报错误到 aegis-web-sdk（项目锁定 RUM）
 * - 2026-08 审查：文案消费 error-pages 字典（三语）；不向用户展示
 *   error.message（安全）；destructive tone 标识系统级错误
 *
 * @param error - Next.js 注入的 Error 实例（仅上报，不展示）
 * @param reset - Next.js 提供的重试函数
 * @returns 错误边界 JSX
 */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    try {
      const aegis = jsonObject(globalThis.aegis);
      const reporter = aegis?.reportAllError;
      if (typeof reporter === "function") {
        Reflect.apply(reporter, aegis, [{ msg: error.message, stack: error.stack }]);
      }
    } catch {
      // 上报失败静默
    }
  }, [error]);

  const content = useIntlayer("error-pages");
  const { locale } = useLocale();

  return (
    <main aria-labelledby="error-title" className="flex min-h-svh flex-col bg-background">
      <div className="flex flex-1 flex-col justify-center">
        <ErrorState
          content={{
            statusLabel: content.pageErrorStatusLabel,
            title: content.pageErrorTitle,
            description: content.pageErrorDescription,
          }}
          statusText="500"
          tone="destructive"
          titleId="error-title"
        >
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button type="button" className="w-full sm:w-auto" onClick={reset}>
              {content.pageErrorRetry}
            </Button>
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <Link href={getLocalizedUrl("/", locale)}>{content.backHome}</Link>
            </Button>
          </div>
        </ErrorState>
      </div>
    </main>
  );
}
