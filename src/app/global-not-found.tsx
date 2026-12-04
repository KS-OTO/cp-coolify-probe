import { getHTMLTextDir, getIntlayer } from "intlayer";
import { getLocale } from "next-intlayer/server";

import "@/app/globals.css";
import { NotFoundShell } from "@/components/layout/NotFoundShell";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * 全局 404 兜底页（Next 16 `global-not-found` 文件约定，issue #74）。
 *
 * 本应用无 `app/layout.tsx` 根布局（`[locale]/layout.tsx` 即根布局），任何
 * notFound()（页面级、LocaleGate 级）最终都汇入 `/_not-found` 通道渲染，
 * 无布局宿主可承载 `app/not-found.tsx` 边界——该约定独立渲染**完整文档**
 * （必须自带 `<html>` / `<body>`）。启用需 `experimental.globalNotFound: true`
 * （见 next.config.ts）。
 *
 * 品牌外壳复用 NotFoundShell（与 `app/not-found.tsx` 同构），
 * 语言经 `getLocale()`（header → cookie → Accept-Language → defaultLocale）。
 *
 * @returns 完整 HTML 文档的 404 页
 */
export default async function GlobalNotFound() {
  const locale = await getLocale();
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("not-found", safeLocale);

  return (
    <html lang={safeLocale} dir={getHTMLTextDir(safeLocale)} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <NotFoundShell locale={safeLocale} content={content} />
      </body>
    </html>
  );
}
