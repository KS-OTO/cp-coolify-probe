import Link from "next/link";

import { getIntlayer, getLocalizedUrl } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { ErrorState } from "@/components/layout/ErrorState";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * P12 403 无权限页（Next.js forbidden 约定，2026-08 错误页状态族重构）。
 *
 * U/A 端守卫失败的统一落点；替代回 404 的错误体验。
 * 与 404/500 共享 ErrorState 骨架（状态 Badge + 装饰状态码 + 主次操作）；
 * 权限不足非系统崩溃——默认 tone（不使用大面积 destructive 红色）。
 *
 * @returns 403 页 JSX
 */
export default async function ForbiddenPage() {
  const locale = await getLocale();
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("error-pages", safeLocale);

  return (
    <main aria-labelledby="forbidden-title" className="flex min-h-svh flex-col bg-background">
      <div className="flex flex-1 flex-col justify-center">
        <ErrorState
          content={{
            statusLabel: content.forbiddenStatusLabel,
            title: content.forbiddenTitle,
            description: content.forbiddenDescription,
          }}
          statusText="403"
          titleId="forbidden-title"
        >
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button asChild className="w-full sm:w-auto">
              <Link href={getLocalizedUrl("/", safeLocale)}>{content.backHome}</Link>
            </Button>
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <Link href={getLocalizedUrl("/dashboard", safeLocale)}>{content.goDashboard}</Link>
            </Button>
          </div>
        </ErrorState>
      </div>
    </main>
  );
}
