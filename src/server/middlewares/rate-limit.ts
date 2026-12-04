import { type RateLimitResult } from "@orpc/ratelimit";
/**
 * oRPC 限流检查（官方 MemoryRateLimiter + 标准 RateLimit-* 响应头）。
 *
 * @remarks
 * - 多实例一致性由 US-05（Redis）承接；此处保持官方 MemoryRateLimiter。
 * - 同一请求内多个中间件（auth / requirePermission）可能重复检查同一 key，
 *   用 WeakMap<Headers, Set> 去重，语义对齐官方 `ratelimit({ dedupe: true })`。
 * - `RateLimitHandlerPlugin` 负责把中间件 context 的检查结果写入响应头；
 *   本模块在直调路径同时写标准头，确保 429 一定带 Retry-After。
 */
import { ORPCError } from "@orpc/server";

import { MemoryRateLimiter } from "@orpc/ratelimit/memory";

const rateLimiter = new MemoryRateLimiter({ maxRequests: 100, window: 60_000 });
const sensitiveRateLimiter = new MemoryRateLimiter({ maxRequests: 3, window: 10_000 });

/** 单请求内已检查的 (limiter,key)，防 auth + permission 重复计数。 */
const checkedKeys = new WeakMap<Headers, Set<string>>();

function alreadyChecked(resHeaders: Headers | undefined, key: string): boolean {
  if (!resHeaders) return false;
  const set = checkedKeys.get(resHeaders) ?? new Set<string>();
  if (set.has(key)) return true;
  set.add(key);
  checkedKeys.set(resHeaders, set);
  return false;
}

function setRateLimitHeaders(resHeaders: Headers | undefined, result: RateLimitResult): void {
  if (!resHeaders) return;
  if (result.limit !== undefined) resHeaders.set("ratelimit-limit", String(result.limit));
  if (result.remaining !== undefined) {
    resHeaders.set("ratelimit-remaining", String(result.remaining));
  }
  if (result.reset !== undefined) resHeaders.set("ratelimit-reset", String(result.reset));
  if (!result.success && result.reset !== undefined) {
    resHeaders.set(
      "retry-after",
      String(Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))),
    );
  }
}

async function enforce(
  limiter: MemoryRateLimiter,
  key: string,
  resHeaders: Headers | undefined,
): Promise<void> {
  if (alreadyChecked(resHeaders, `${limiter === rateLimiter ? "user" : "sensitive"}:${key}`))
    return;
  const result = await limiter.limit(key);
  setRateLimitHeaders(resHeaders, result);
  if (!result.success) {
    throw new ORPCError("RATE_LIMITED", { message: "请求过于频繁，请稍后再试" });
  }
}

/** 敏感凭证操作限流（按 IP；超限 429 + Retry-After）。 */
export async function checkSensitiveRateLimit(
  ip: string | undefined,
  resHeaders?: Headers,
): Promise<void> {
  await enforce(sensitiveRateLimiter, `sensitive:${ip ?? "unknown"}`, resHeaders);
}

/** 认证后/匿名兜底限流（按用户或 IP；超限 429 + Retry-After）。 */
export async function checkRateLimit(
  userId: string | undefined,
  ip: string | undefined,
  resHeaders?: Headers,
): Promise<void> {
  await enforce(rateLimiter, userId ?? `ip:${ip ?? "unknown"}`, resHeaders);
}
