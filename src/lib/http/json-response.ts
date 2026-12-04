/**
 * Route Handler JSON 响应工具。
 *
 * 统一 no-store 语义的可复用出口（一次性数据/错误响应均不可缓存）。
 */

/**
 * 构造 JSON 响应并附加 no-store 缓存头。
 *
 * @param body - JSON 序列化载荷
 * @param status - HTTP 状态码
 * @returns Response
 */
export function jsonResponseNoStore(body: Record<string, string>, status: number): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

/**
 * 为 Route Handler 响应强制附加 `Cache-Control: no-store` 与 `Vary: Cookie`。
 *
 * 用于认证/oRPC 等动态接口：EdgeOne 对缺少缓存头的 GET 响应按默认规则缓存
 * （实测 `/api/auth/organization/list` 被 CDN 缓存 24h，跨用户返回陈旧数据），
 * 因此动态 API 必须在源站显式声明不可缓存。
 *
 * @param response - 源站响应（可变 headers）
 * @returns 同一响应对象（已设置缓存头）
 */
export function withNoStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  // 幂等：已声明 Cookie Vary（大小写不敏感）则不重复追加（多挂载点叠加
  // withNoStore/next.config 规则时避免 "Cookie, Cookie" 脏值）
  const vary = response.headers.get("vary") ?? "";
  if (!vary.split(",").some((token) => token.trim().toLowerCase() === "cookie")) {
    response.headers.append("vary", "Cookie");
  }
  return response;
}

/** next.config `headers()` 单条声明（键值形态） */
export interface HeaderRuleEntry {
  key: string;
  value: string;
}

/**
 * 页面级不可缓存头（A-06 源站纵深，05-security §6.4 修复二）：
 * locale HTML/RSC 响应随会话变化，边缘（EdgeOne）按 URL 缓存即跨用户泄露。
 * `private, no-store` 阻断共享缓存，`Vary: Cookie` 让任何仍按 key 分层的
 * 中间层把会话 cookie 计入缓存键。
 *
 * 权威防线在边缘规则（`docs/deploy/edgeone-cache.md`），本源站头为纵深；
 * 两者缺一不可（源站头可被边缘规则覆盖——历史事故根因）。
 */
export const DYNAMIC_PAGE_CACHE_HEADERS: readonly HeaderRuleEntry[] = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "Vary", value: "Cookie" },
];

/** next.config `headers()` 规则条目（source + headers） */
export interface PageCacheHeaderRule {
  source: string;
  headers: HeaderRuleEntry[];
}

/**
 * 构造注入 `DYNAMIC_PAGE_CACHE_HEADERS` 的页面缓存规则（A-06「含 matcher
 * 遗漏面」：locale 前缀页 + 无 locale 前缀的动态 HTML 兜底面）。
 *
 * @param extraBySource - 各 source 需与缓存头合并的附加头（如安全头组）
 * @returns 规则数组（供 next.config headers() 直接展开）
 */
export function buildPageCacheRules(
  extraBySource: Readonly<Record<string, readonly HeaderRuleEntry[]>> = {},
): PageCacheHeaderRule[] {
  const sources = ["/:locale(zh-CN|zh-HK|en)/:path*", "/", "/_not-found"];
  return sources.map((source) => ({
    source,
    headers: [...(extraBySource[source] ?? []), ...DYNAMIC_PAGE_CACHE_HEADERS],
  }));
}
