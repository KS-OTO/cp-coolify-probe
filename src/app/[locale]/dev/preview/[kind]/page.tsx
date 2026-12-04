import Link from "next/link";
import { notFound } from "next/navigation";

import { getIntlayer, getLocalizedUrl } from "intlayer";

import { ErrorState } from "@/components/layout/ErrorState";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * 错误页预览路由（dev-only，前端/QA/产品审查 2026-08）。
 *
 * 背景：403/500 是错误边界（非路由）——直接访问 `/403` 等路径得到 404，
 * 用户/QA 无法预览错误页真实渲染。本路由在**非生产**环境提供
 * `/zh-CN/dev/preview/403|500` 预览（ErrorState 真实骨架 + 三语文案），
 * 生产环境 notFound() 拒绝访问。
 *
 * @param props - 路由参数（params.kind: 403|500）
 * @returns 错误页预览 JSX
 */
export default async function ErrorPreviewPage({
  params,
}: {
  params: Promise<{ locale: string; kind: string }>;
}) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const { locale, kind } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  if (kind !== "403" && kind !== "500") notFound();
  const content = getIntlayer("error-pages", safeLocale);

  const isForbidden = kind === "403";
  return (
    <main
      aria-labelledby={isForbidden ? "forbidden-title" : "error-title"}
      className="flex min-h-svh flex-col bg-background"
    >
      <div className="flex flex-1 flex-col justify-center">
        <ErrorState
          content={
            isForbidden
              ? {
                  statusLabel: content.forbiddenStatusLabel,
                  title: content.forbiddenTitle,
                  description: content.forbiddenDescription,
                }
              : {
                  statusLabel: content.pageErrorStatusLabel,
                  title: content.pageErrorTitle,
                  description: content.pageErrorDescription,
                }
          }
          statusText={kind}
          tone={isForbidden ? "default" : "destructive"}
          titleId={isForbidden ? "forbidden-title" : "error-title"}
        >
          <Button asChild variant="outline" className="w-full sm:w-auto">
            <Link href={getLocalizedUrl("/", safeLocale)}>{content.backHome}</Link>
          </Button>
        </ErrorState>
      </div>
    </main>
  );
}
