"use client";

import { useIntlayer, useLocale } from "next-intlayer";

import { NotFoundContent } from "@/components/layout/NotFoundContent";
import PublicLayout from "@/components/layout/PublicLayout";

/**
 * 404 页面（P09，locale 级，shadcn 体系，2026-08 体验审查重设计）。
 *
 * 当 [locale] 段内 notFound() 抛出时渲染；文案由 intlayer 字典驱动
 * （key: "not-found"），链接按当前语言生成（getLocalizedUrl）。
 * Provider 链（IntlayerClientProvider）由 [locale]/layout 提供。
 * 与根级 not-found 共享 NotFoundContent（统一品牌与排版）。
 *
 * @returns 404 页 JSX
 */
export default function NotFoundPage() {
  const { locale } = useLocale();
  const content = useIntlayer("not-found");

  return (
    <PublicLayout>
      <main aria-labelledby="not-found-title" className="flex w-full flex-col">
        <NotFoundContent content={content} locale={locale} />
      </main>
    </PublicLayout>
  );
}
