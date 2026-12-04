import { getIntlayer } from "intlayer";
import { getLocale } from "next-intlayer/server";

// 2026-08-17 体验审查：root not-found 不在 [locale]/layout 内，
// 需显式引入全局 CSS（此前 404 页纯文字无样式——线上实测无 stylesheet link）
import "@/app/globals.css";
import { NotFoundShell } from "@/components/layout/NotFoundShell";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * 全局 404 兜底页（shadcn 体系，2026-08 体验审查重设计）。
 *
 * 触发场景：URL 不匹配任何路由（包括 `[locale]` 段下不存在的子路由），
 * Next.js 渲染根级 not-found——该页面**不在 `[locale]/layout` 内**，
 * 因此依赖全局 globals.css（Tailwind 变量已在根布局引入，样式全局生效）。
 *
 * 语言：无 params，通过 `getLocale()`（header → cookie → Accept-Language →
 * defaultLocale 级联）确定；文案读取 `not-found` 字典。
 *
 * 与 `[locale]/not-found.tsx` 共享 NotFoundContent，品牌外壳复用
 * NotFoundShell（与 `app/global-not-found.tsx` 同构）。
 *
 * @returns 404 页 JSX
 */
export default async function NotFound() {
  const locale = await getLocale();
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("not-found", safeLocale);

  return <NotFoundShell locale={safeLocale} content={content} />;
}
