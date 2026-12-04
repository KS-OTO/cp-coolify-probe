import { getIntlayer } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * 设置页路由级加载边界（2026-08 体验审查：security 页跨洋 8s+，
 * 无 loading 时用户误以为导航失效）。
 *
 * @remarks `aria-label` 走 `settings` 字典（Server 侧 `getIntlayer`），
 * 与其它设置页文案同源，不硬编码界面语言。
 *
 * @returns 页面骨架 JSX
 */
export default async function SettingsLoading() {
  const rawLocale = await getLocale();
  const safeLocale = isValidLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const content = getIntlayer("settings", safeLocale);

  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label={content.loadingLabel}>
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-40 rounded-lg" />
      <Skeleton className="h-40 rounded-lg" />
    </div>
  );
}
