import type { MetadataRoute } from "next";

import { ROBOTS_DISALLOW_PATTERNS, SITE_URL, robotsAllowPatterns } from "../config/seo";
import { getSiteConfig, resolveSiteBaseUrl } from "../lib/site-config";

/**
 * 生成 robots.txt 配置。
 *
 * 应用运行在 `prefix-all` 路由模式（见 intlayer.config.ts 与 src/proxy.ts），
 * 所有真实 URL 均带语言前缀（如 /zh-CN/admin），因此：
 * - `disallow` 使用 斜杠星号 + 路径 的通配模式（robots.txt 标准通配符），
 *   覆盖任意语言前缀下的私有路径；
 * - `allow` 枚举各语言前缀下的公开登录/注册页——robots 采用最长匹配
 *   优先语义，具体 allow（如 /zh-CN/auth/login）优先于通配 disallow。
 *
 * @param baseUrl - 站点基地址（默认取 SITE_URL，测试可注入）
 * @returns Next.js MetadataRoute.Robots 配置对象
 */
export function generateRobotsConfig(baseUrl: string = SITE_URL): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", ...robotsAllowPatterns()],
      disallow: [...ROBOTS_DISALLOW_PATTERNS],
    },
    sitemap: `${baseUrl.replace(/\/+$/, "")}/sitemap.xml`,
    host: baseUrl.replace(/\/+$/, ""),
  };
}

// 站点地址存 DB：必须每请求读取，静态化会固化构建时/兜底值
export const dynamic = "force-dynamic";

/**
 * Next.js 约定的 robots 路由入口（站点地址优先取系统设置）。
 *
 * @returns robots.txt 配置对象
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = await getSiteConfig();
  return generateRobotsConfig(resolveSiteBaseUrl(site.url));
}
