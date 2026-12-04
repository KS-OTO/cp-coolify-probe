/**
 * 进程内滑动窗口限流（通用）。
 *
 * 口径与 rule-data 读限流一致：单进程内存桶，只约束写放大，不替代鉴权。
 * 本模块零依赖（不 import oRPC），命中时抛 {@link RateLimitExceeded}，
 * 由端点侧翻译成契约错误（保证 `lib/contract` 可被任意运行时复用）。
 *
 * 分桶维度由调用方决定（设备 ID、IP、账号 ID），同桶键互不挤占。
 */

/** 限流器配置 */
export interface SlidingWindowLimitOptions {
  /** 窗口内允许的次数 */
  limit: number;
  /** 窗口长度（毫秒） */
  windowMs: number;
  /** 桶数量上限（防进程内无界增长，默认 50k） */
  maxBuckets?: number;
}

/** 命中限流时抛出的错误（不含 HTTP 语义，由端点映射） */
export class RateLimitExceeded extends Error {
  /** 窗口内允许的次数 */
  readonly limit: number;
  /** 建议重试等待（秒，≥1） */
  readonly retryAfter: number;
  /** 当前窗口剩余额度（恒为 0） */
  readonly remaining = 0;
  /** 窗口长度（毫秒；写响应头用） */
  readonly windowMs: number;

  /**
   * @param limit - 窗口额度
   * @param retryAfter - 建议等待秒数
   * @param windowMs - 窗口长度（毫秒）
   */
  constructor(limit: number, retryAfter: number, windowMs: number) {
    super(`rate limit exceeded: ${limit} per window`);
    this.name = "RateLimitExceeded";
    this.limit = limit;
    this.retryAfter = retryAfter;
    this.windowMs = windowMs;
  }
}

/** 限流器 */
export interface SlidingWindowLimiter {
  /** 窗口额度 */
  readonly limit: number;
  /** 窗口长度（毫秒） */
  readonly windowMs: number;
  /**
   * 判定并计数。
   *
   * @param key - 桶键（设备 ID / IP / 账号 ID）
   * @param now - 当前时间（测试注入）
   * @returns 本次请求计入后的剩余额度
   * @throws {@link RateLimitExceeded} 超过窗口额度
   */
  take(key: string, now?: number): { remaining: number };
  /** 清空所有桶（仅测试使用） */
  reset(): void;
}

/** 默认桶上限 */
const DEFAULT_MAX_BUCKETS = 50_000;

/**
 * 构造滑动窗口限流器。
 *
 * @param options - 限流配置
 * @returns 限流器实例
 */
export function createSlidingWindowLimiter(
  options: SlidingWindowLimitOptions,
): SlidingWindowLimiter {
  const { limit, windowMs } = options;
  const maxBuckets = options.maxBuckets ?? DEFAULT_MAX_BUCKETS;
  const buckets = new Map<string, number[]>();

  const prune = (now: number): void => {
    const windowStart = now - windowMs;
    for (const [key, bucket] of buckets) {
      const last = bucket[bucket.length - 1];
      if (last === undefined || last <= windowStart) buckets.delete(key);
    }
  };

  return {
    limit,
    windowMs,
    take(key, now = Date.now()) {
      if (buckets.size > maxBuckets) prune(now);

      const windowStart = now - windowMs;
      const bucket = (buckets.get(key) ?? []).filter((at) => at > windowStart);

      if (bucket.length >= limit) {
        const oldest = bucket[0] ?? now;
        const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        buckets.set(key, bucket);
        throw new RateLimitExceeded(limit, retryAfter, windowMs);
      }

      bucket.push(now);
      buckets.set(key, bucket);
      return { remaining: limit - bucket.length };
    },
    reset() {
      buckets.clear();
    },
  };
}

/**
 * 把限流结果写进响应头（`RateLimit-*` 与 `Retry-After`）。
 *
 * @param resHeaders - 响应头；插件缺失时传 undefined
 * @param limit - 窗口额度
 * @param windowMs - 窗口长度
 * @param now - 当前时间
 * @param remaining - 本次计入后的剩余额度
 * @param retryAfter - 命中限流时的建议等待秒数
 */
export function writeRateLimitHeaders(
  resHeaders: Headers | undefined,
  limit: number,
  windowMs: number,
  now: number,
  remaining: number,
  retryAfter?: number,
): void {
  if (resHeaders === undefined) return;
  resHeaders.set("ratelimit-limit", String(limit));
  resHeaders.set("ratelimit-remaining", String(remaining));
  resHeaders.set("ratelimit-reset", String(Math.ceil((now + windowMs) / 1000)));
  if (retryAfter !== undefined) resHeaders.set("retry-after", String(retryAfter));
}
