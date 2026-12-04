import { redirect } from "next/navigation";

import { getLocale } from "next-intlayer/server";

import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * U08 安全中心聚合壳默认路由：重定向至「账户」Tab（官方 viewPaths.settings.account）。
 *
 * @returns 重定向
 */
export default async function SettingsIndexPage() {
  const locale = await getLocale();
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  redirect(`/${safeLocale}/dashboard/settings/account`);
}
