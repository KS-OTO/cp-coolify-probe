import type { Metadata } from "next";

import { cn } from "cn";
import { getIntlayer, getLocalizedUrl } from "intlayer";
import { ShieldCheck } from "lucide-react";
import { getLocale } from "next-intlayer/server";

import { buttonVariants } from "@/components/ui/button";
import { DEFAULT_LOCALE, isValidLocale, type AppLocale } from "@/lib/i18n/locales";
import { displayText } from "@/lib/text";

/**
 * 账号删除完成落点（A-35）。
 *
 * better-auth 的删除确认回调默认 `callbackURL="/"`（`ba/api/routes/update-user.mjs:314`）：
 * 删除完成后落到**无 locale 前缀**的首页，既没有「已删除」确认，也被 proxy
 * 再重定向一次；换设备/换浏览器打开确认链接时会话不存在，用户只会看到裸 404，
 * 于是反复重试不可逆操作。本页承接同浏览器完成删除后的确认，并把跨设备
 * 失败的处置方式写清。
 *
 * 会话在删除成功时已被销毁，因此本页**不读会话**、不做登录判断——
 * 任何访客（含刚被删除的账号本人）都应看到这段说明；同时 `noindex`，
 * 避免被搜索引擎收录。
 *
 * @returns 删除完成页 JSX
 */
export default async function AccountDeletedPage() {
  const locale = await getLocale();
  const safeLocale: AppLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("auth-flows", safeLocale);

  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
        <div className="flex size-16 items-center justify-center rounded-full bg-success/10">
          <ShieldCheck className="size-8 text-success" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-foreground">
            {content["accountDeleted.title"]}
          </h1>
          <p className="text-sm text-muted-foreground">{content["accountDeleted.description"]}</p>
        </div>

        <div className="w-full space-y-1 rounded-lg border bg-muted/40 p-4 text-left">
          <p className="text-sm font-medium">{content["accountDeleted.crossDeviceTitle"]}</p>
          <p className="text-xs text-muted-foreground">
            {content["accountDeleted.crossDeviceDescription"]}
          </p>
        </div>

        <a
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          href={getLocalizedUrl("/auth/sign-in", safeLocale)}
        >
          {content["accountDeleted.backToSignIn"]}
        </a>
      </div>
    </div>
  );
}

/**
 * 删除完成页元数据（A-60：三语字典驱动，不硬编码英文）。
 *
 * @param props - 路由参数
 * @param props.params - locale
 * @returns Metadata
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const safeLocale: AppLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("auth-flows", safeLocale);
  return {
    title: displayText(content["accountDeleted.title"]),
    description: displayText(content["accountDeleted.description"]),
    robots: "noindex",
  };
}
