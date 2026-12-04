/**
 * SEO 共享配置（sitemap.ts 与 robots.ts 的单一事实源）。
 *
 * 变更公开路由或站点基地址时只需修改本文件，避免 sitemap 与 robots.txt 漂移。
 */
import { APP_LOCALES } from "../lib/i18n/locales";

/**
 * 站点基地址。
 *
 * ⚠️ 生产部署前必须通过 `NEXT_PUBLIC_SITE_URL` 注入真实域名
 * （如 https://your-domain.com），未配置时回退到占位的 https://example.com。
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://example.com").replace(
  /\/+$/,
  "",
);

/**
 * 公开可索引路由（与 `src/proxy.ts` 放行规则保持一致）。
 */
export const PUBLIC_ROUTES = ["/", "/auth/login", "/auth/register"] as const;

/**
 * 禁止搜索引擎索引的私有/内部路径（裸路径，prefix-all 模式下的
 * robots 通配与 allow 明细由下方导出派生）。
 */
export const DISALLOWED_ROUTES = ["/admin", "/dashboard", "/api", "/auth"] as const;

/**
 * prefix-all 模式下的 robots disallow 通配模式。
 *
 * 实际 URL 均带语言前缀（/zh-CN/admin…），故用 斜杠星号 + 路径 的通配模式
 * 覆盖任意语言前缀；星号为 robots.txt 标准通配符。
 */
export const ROBOTS_DISALLOW_PATTERNS = DISALLOWED_ROUTES.map((r) => `/*${r}`) as readonly string[];

/**
 * prefix-all 模式下的 robots allow 明细（三语枚举公开路由）。
 *
 * robots 采用最长匹配优先：具体 allow 路径（如 /zh-CN/auth/login）
 * 长于通配 disallow，allow 优先于 disallow，从而放行公开登录/注册页。
 *
 * @returns 各语言前缀下的公开路由 allow 模式
 */
export function robotsAllowPatterns(): string[] {
  return APP_LOCALES.flatMap((locale) =>
    PUBLIC_ROUTES.filter((route) => route !== "/").map((route) => `/${locale}${route}`),
  );
}

/**
 * 将相对路径规范化为站点绝对 URL。
 *
 * 兼容 `baseUrl` 带尾斜杠的配置（避免 `https://x.com//zh-CN` 双斜杠）。
 *
 * @param path - 相对路径（如 /zh-CN）
 * @param baseUrl - 站点基地址
 * @returns 绝对 URL
 */
export function toAbsoluteUrl(path: string, baseUrl: string = SITE_URL): string {
  return `${baseUrl.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}
