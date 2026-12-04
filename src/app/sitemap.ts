import type { MetadataRoute } from "next";

import { getMultilingualUrls } from "intlayer";

import { PUBLIC_ROUTES, SITE_URL, toAbsoluteUrl } from "../config/seo";
import { APP_LOCALES, DEFAULT_LOCALE } from "../lib/i18n/locales";
import { getSiteConfig, resolveSiteBaseUrl } from "../lib/site-config";

/**
 * 生成 sitemap 条目。
 *
 * 每个公开路由按 `prefix-all` 模式展开为三个语言的条目（与
 * `src/app/[locale]` 段式路由一致，三种语言均带前缀）；每个条目
 * 都携带 `alternates.languages`（三语绝对地址）与 `x-default`
 * （指向默认语言 zh-CN 的对应地址）。
 *
 * @param baseUrl - 站点基地址（默认取 SITE_URL，测试可注入）
 * @returns Next.js MetadataRoute.Sitemap 条目数组
 */
export function generateSitemapEntries(baseUrl: string = SITE_URL): MetadataRoute.Sitemap {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  return PUBLIC_ROUTES.flatMap((route) => {
    // prefix-all：与 [locale] 段式路由一致，zh-CN / zh-HK / en 均带语言前缀
    const urls = getMultilingualUrls(route, {
      locales: [...APP_LOCALES],
      defaultLocale: DEFAULT_LOCALE,
      mode: "prefix-all",
    });
    // 同路由内 languages 映射固定，仅构建一次（避免每个条目重复计算）
    const languages = Object.fromEntries(
      Object.entries(urls).map(([lang, localizedPath]) => [
        lang,
        toAbsoluteUrl(localizedPath, normalizedBase),
      ]),
    );
    return Object.entries(urls).map(([, path]) => ({
      url: toAbsoluteUrl(path, normalizedBase),
      alternates: {
        languages: {
          ...languages,
          // x-default 指向默认语言（zh-CN）的对应页面地址
          "x-default": toAbsoluteUrl(urls[DEFAULT_LOCALE] ?? path, normalizedBase),
        },
      },
    }));
  });
}

// 站点地址存 DB：必须每请求读取，静态化会固化构建时/兜底值
export const dynamic = "force-dynamic";

/**
 * Next.js 约定的 sitemap 路由入口（站点地址优先取系统设置）。
 *
 * @returns 三语 sitemap 条目数组
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = await getSiteConfig();
  return generateSitemapEntries(resolveSiteBaseUrl(site.url));
}
