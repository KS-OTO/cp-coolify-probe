import Link from "next/link";

import { getLocalizedUrl } from "intlayer";

import { NotFoundContent } from "@/components/layout/NotFoundContent";

/**
 * 404 品牌外壳（root 兜底页与 global-not-found 复用——消除重复 JSX 子树）。
 *
 * 结构：`<main>` 外壳 + 轻量头部（Logo + 返回首页链接，root 兜底页不依赖
 * 任何 Provider）+ 居中 NotFoundContent。两个消费方的差异仅在于文档宿主：
 * `app/not-found.tsx` 渲染片段，`app/global-not-found.tsx`（Next 16
 * `global-not-found` 约定）自带 `<html>/<body>` 完整文档。
 *
 * @param props - 外壳属性
 * @param props.locale - 已校验的当前语言（链接按语言显式生成）
 * @param props.content - not-found 字典内容（Intlayer 节点/string 均可）
 * @returns 404 页外壳 JSX
 */
export function NotFoundShell({
  locale,
  content,
}: {
  locale: string;
  content: Parameters<typeof NotFoundContent>[0]["content"];
}) {
  return (
    <main
      aria-labelledby="not-found-title"
      className="relative flex min-h-svh flex-col bg-background"
    >
      {/* 轻量外壳（root 兜底页不依赖任何 Provider）：Logo + 首页链接 */}
      <header className="flex h-16 shrink-0 items-center justify-between px-4 sm:px-6 md:px-12">
        <Link href={getLocalizedUrl("/", locale)} className="flex items-center gap-2 font-semibold">
          <span className="size-6 rounded-md bg-primary" aria-hidden="true" />
          Open Template
        </Link>
        <Link
          href={getLocalizedUrl("/", locale)}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          {content.backHome}
        </Link>
      </header>

      <div className="flex flex-1 flex-col justify-center">
        <NotFoundContent content={content} locale={locale} />
      </div>
    </main>
  );
}
