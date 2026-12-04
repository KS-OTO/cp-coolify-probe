import Link from "next/link";

import { getIntlayer, getLocalizedUrl } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { ErrorState } from "@/components/layout/ErrorState";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * P13 系统维护页（维护中状态，2026-08 错误页状态族重构）。
 *
 * P2-15 决策（2026-11-22 审计收官）：本期不启用维护开关接线——
 * `system_settings` 无 maintenance 键，`src/proxy.ts` 也不拦截请求，本页
 * 只是可被手工跳转的固定路由。禁用说明在「系统设置」页显式告知管理员
 * （`admin-system.maintenanceDisabledNote`），避免误以为已接线。
 * 与 404/403/500 共享 ErrorState 骨架（默认 tone——维护是计划性事件，
 * 非错误）。
 *
 * @returns 维护页 JSX
 */
export default async function MaintenancePage() {
  const locale = await getLocale();
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("error-pages", safeLocale);

  return (
    <main aria-labelledby="maintenance-title" className="flex min-h-svh flex-col bg-background">
      {/* 品牌外壳（维护是计划性品牌露出场景，非纯错误态——与 root 404 同款 Logo 条） */}
      <header className="flex h-16 shrink-0 items-center px-4 sm:px-6 md:px-12">
        <Link
          href={getLocalizedUrl("/", safeLocale)}
          className="flex items-center gap-2 font-semibold"
        >
          <span className="size-6 rounded-md bg-primary" aria-hidden="true" />
          Open Template
        </Link>
      </header>
      <div className="flex flex-1 flex-col justify-center">
        <ErrorState
          content={{
            statusLabel: content.maintenanceStatusLabel,
            title: content.maintenanceTitle,
            description: content.maintenanceDescription,
          }}
          statusText="503"
          titleId="maintenance-title"
        >
          <Button asChild variant="outline" className="w-full sm:w-auto">
            <Link href={getLocalizedUrl("/", safeLocale)}>{content.backHome}</Link>
          </Button>
        </ErrorState>
      </div>
    </main>
  );
}
