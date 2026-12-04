import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";

import { getHTMLTextDir, getIntlayer, getMultilingualUrls } from "intlayer";
import { NextIntlClientProvider } from "next-intl";
import { IntlayerProvider } from "next-intlayer/server";

import LocaleGate from "@/app/[locale]/locale-gate";
import { AegisProvider } from "@/components/aegis-provider";
import { AuthDataProvider } from "@/components/auth/auth-data-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { toAbsoluteUrl } from "@/config/seo";
import { getPublicOAuthProviders } from "@/data/oauth-providers";
import { getAuthCapabilities } from "@/lib/auth/config";
import { getEnvSocialProviderIds } from "@/lib/auth/env-social-providers";
import { toSocialProviderDisplay } from "@/lib/auth/social-provider-display";
import { DEFAULT_LOCALE, isValidLocale, type AppLocale } from "@/lib/i18n/locales";
import { getSiteConfig, resolveSiteBaseUrl } from "@/lib/site-config";
import "@/app/globals.css";

/** Open Graph 协议要求的 locale 标签（下划线分隔） */
const ogLocaleMap: Record<AppLocale, string> = {
  "zh-CN": "zh_CN",
  "zh-HK": "zh_HK",
  en: "en_US",
};

/**
 * 主题初始化内联脚本（防 FOUC 白闪；与 theme-provider.tsx 的 localStorage 约定一致）：
 * - "dark" → 暗色；"light" → 亮色；"system" 或缺省 → 跟随 prefers-color-scheme
 * - head 内联同步执行，保证暗色用户首帧即暗色（外链方案存在网络往返导致首帧闪白）
 */
const THEME_INIT_SCRIPT = `(function () {
  try {
    var s = localStorage.getItem("theme");
    var d = s === "dark" || ((!s || s === "system") && window.matchMedia("(prefers-color-scheme: dark)").matches);
    var r = document.documentElement;
    r.classList.toggle("dark", d);
    r.style.colorScheme = d ? "dark" : "light";
  } catch (e) {}
})();`;

/**
 * 预生成三种语言路由（zh-CN / zh-HK / en）。
 *
 * 使用 intlayer 官方导出：随 `intlayer.config.ts` 的 locales 自动生成，
 * 新增语言时无需修改本文件（单一来源）。
 */
export { generateStaticParams } from "next-intlayer";

/**
 * 元数据（标题、描述、canonical、hreflang）按 locale 动态注入。
 *
 * 文案由 intlayer 字典驱动（key: "metadata"，见 metadata.content.ts）；
 * 三语 URL 映射由 `getMultilingualUrls` 生成（prefix-all：全部带前缀）。
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const safeLocale: AppLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;

  const [site, dictionary] = await Promise.all([
    getSiteConfig(),
    Promise.resolve(getIntlayer("metadata", safeLocale)),
  ]);
  const title = site.name || dictionary.title;
  const description = site.description || dictionary.description;
  const baseUrl = resolveSiteBaseUrl(site.url);
  const multilingualUrls = getMultilingualUrls("/");
  const localizedPath = multilingualUrls[safeLocale] ?? `/${safeLocale}`;
  const canonical = toAbsoluteUrl(localizedPath, baseUrl);
  const icon = site.logo
    ? /^https?:\/\//i.test(site.logo)
      ? site.logo
      : toAbsoluteUrl(site.logo, baseUrl)
    : toAbsoluteUrl("/default-favicon.ico", baseUrl);

  return {
    metadataBase: new URL(baseUrl),
    title,
    description,
    icons: {
      icon: icon,
      apple: icon,
    },
    alternates: {
      canonical,
      languages: {
        ...Object.fromEntries(
          Object.entries(multilingualUrls).map(([lang, path]) => [
            lang,
            toAbsoluteUrl(path, baseUrl),
          ]),
        ),
        "x-default": toAbsoluteUrl(`/${DEFAULT_LOCALE}`, baseUrl),
      },
    },
    openGraph: {
      url: canonical,
      locale: ogLocaleMap[safeLocale],
      siteName: title,
      title,
      description,
      ...(site.logo ? { images: [{ url: icon }] } : {}),
    },
    ...(site.logo
      ? {
          twitter: {
            card: "summary_large_image" as const,
            title,
            description,
            images: [icon],
          },
        }
      : {}),
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/**
 * 国际化路由层 Root Layout（v2.1 shadcn 体系）。
 *
 * Provider 链（自外向内）：
 * - ThemeProvider（next-themes，明亮/暗黑双模式，CSS 变量驱动）
 * - IntlayerClientProvider（intlayer 客户端字典上下文，useIntlayer 依赖）
 * - AuthDataProvider（auth 数据层：内部装配 QueryClientProvider + AuthProvider，
 *   业务组件经 @better-auth-ui/react hooks 消费；见 src/components/auth/auth-data-provider.tsx）
 * - NextIntlClientProvider（next-intl 地域化格式化上下文，useFormatter 依赖；
 *   locale/timeZone 由 src/lib/i18n/request.ts 提供）
 * - Toaster（sonner 全局通知，shadcn 生态）
 *
 * @param props - 布局属性
 * @returns 根布局
 */
export default async function RootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  // 无效 locale 不在此处抛 notFound()（issue #74 实验结论）：本文件是根布局，
  // 根布局层抛出时无外层布局可承载 not-found 边界，Next 只会输出 404 空壳；
  // `dynamicParams = false` 的路由级 404 同样是空壳。故 layout 保持 locale
  // 兜底（Provider 链需要合法 locale），改由子组件 LocaleGate 在布局**内部**
  // 抛出，由 `[locale]/not-found.tsx` 边界在完整布局壳内渲染品牌化 404
  // （与 announcements/[id] 等页面级 notFound 同机制）。
  const safeLocale: AppLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;

  // 已启用 OAuth 提供方（DB 驱动，社交登录按钮渲染依据；契约 oauth.publicList 同源）
  const oauthProviders = await getPublicOAuthProviders();
  // 环境变量驱动的 QQ/Apple 与 DB 提供方合并展示（服务端注册同源）
  const socialProviderDisplays = [
    ...oauthProviders.map(toSocialProviderDisplay),
    ...getEnvSocialProviderIds().map((id) => toSocialProviderDisplay({ providerId: id, name: id })),
  ];
  // 服务端能力面（契约 3 `getAuthCapabilities()`）：注册是否要求邮箱验证、
  // magic-link 是否可用、删号/改邮箱是否走邮件确认、第二因子集合。
  // 客户端一律不得读 env 猜测能力（A-01/A-41 根因），故在此以 prop 下发。
  const capabilities = await getAuthCapabilities();

  return (
    <html lang={safeLocale} dir={getHTMLTextDir(safeLocale)} suppressHydrationWarning>
      <head>
        {/*
          主题 FOUC 脚本（自研 ThemeProvider 配套）：beforeInteractive 内联同步
          脚本——真正「首帧前」执行（next/script 官方 hoistable 处理，避免 React
          19 对组件树内原生 <script> 的告警；此前裸 <script> 在客户端 RSC 更新中
          重新遇到触发 "Encountered a script tag" 告警，见 docs/bug/bug.txt）；
          与 theme-provider.tsx 的 localStorage("theme") 约定一致。
        */}
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body suppressHydrationWarning>
        <ThemeProvider defaultPreference="system">
          <IntlayerProvider locale={safeLocale}>
            <AuthDataProvider socialProviders={socialProviderDisplays} capabilities={capabilities}>
              <NextIntlClientProvider locale={safeLocale}>
                <AegisProvider />
                <LocaleGate locale={locale}>{children}</LocaleGate>
                <Toaster richColors position="top-center" />
              </NextIntlClientProvider>
            </AuthDataProvider>
          </IntlayerProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
