/**
 * 滑动窗口限流单测（P1-10 抽出的通用件）。
 *
 * 覆盖额度边界、窗口滑出、分桶隔离、桶上限回收与响应头写入，
 * 保证心跳与同意两条链路共用的语义不被任一端点悄悄改写。
 */
import { describe, expect, it } from "bun:test";

import { createSlidingWindowLimiter, RateLimitExceeded, writeRateLimitHeaders } from "./rate-limit";

describe("createSlidingWindowLimiter", () => {
  it("额度内返回递减的剩余次数，第 limit+1 次抛 RateLimitExceeded", () => {
    const limiter = createSlidingWindowLimiter({ limit: 3, windowMs: 60_000 });
    expect(limiter.take("k", 1_000).remaining).toBe(2);
    expect(limiter.take("k", 1_001).remaining).toBe(1);
    expect(limiter.take("k", 1_002).remaining).toBe(0);

    const error = (() => {
      try {
        limiter.take("k", 1_003);
        return null;
      } catch (thrown) {
        return thrown as RateLimitExceeded;
      }
    })();
    expect(error).toBeInstanceOf(RateLimitExceeded);
    expect(error?.limit).toBe(3);
    expect(error?.remaining).toBe(0);
    expect(error?.retryAfter).toBeGreaterThan(0);
  });
  it("窗口滑出后额度恢复（逐次请求时间判定，不按首次）", () => {
    const limiter = createSlidingWindowLimiter({ limit: 2, windowMs: 1_000 });
    limiter.take("k", 0);
    limiter.take("k", 500);
    // 1_001 时 0 已滑出窗口，只剩 500 一次，故仍放行
    expect(limiter.take("k", 1_001).remaining).toBe(0);
    expect(() => limiter.take("k", 1_002)).toThrow(RateLimitExceeded);
    // 1_501 时 500 滑出，仅 1_001/1_002 在窗内 → 放行后满额
    expect(limiter.take("k", 1_501).remaining).toBe(0);
    expect(() => limiter.take("k", 1_502)).toThrow(RateLimitExceeded);
    // 2_003 时 1_001/1_002 滑出，仅 1_501 在窗内 → 放行后满额
    expect(limiter.take("k", 2_003).remaining).toBe(0);
    // 3_010 时窗内已空（最后一次计数 2_003 已滑出）→ 额度完全恢复
    expect(limiter.take("k", 3_010).remaining).toBe(1);
  });

  it("按桶键隔离：不同键互不挤占", () => {
    const limiter = createSlidingWindowLimiter({ limit: 1, windowMs: 60_000 });
    limiter.take("a", 10);
    expect(() => limiter.take("b", 10)).not.toThrow();
  });

  it("reset 清空全部桶", () => {
    const limiter = createSlidingWindowLimiter({ limit: 1, windowMs: 60_000 });
    limiter.take("a", 10);
    limiter.reset();
    expect(limiter.take("a", 11).remaining).toBe(0);
  });

  it("超过桶上限时回收闲置桶：滑出窗口的键重新从满额开始", () => {
    const limiter = createSlidingWindowLimiter({ limit: 1, windowMs: 1_000, maxBuckets: 1 });
    limiter.take("stale", 0);
    expect(() => limiter.take("stale", 1)).toThrow(RateLimitExceeded);
    // 第二个键使桶数超上限，触发 prune 回收已滑出的 stale 桶
    limiter.take("live", 5_000);
    expect(limiter.take("stale", 5_001).remaining).toBe(0);
  });
});

describe("writeRateLimitHeaders", () => {
  it("写标准 RateLimit-* 头并以秒为粒度给出 reset", () => {
    const headers = new Headers();
    writeRateLimitHeaders(headers, 12, 60_000, 1_000, 11);
    expect(headers.get("ratelimit-limit")).toBe("12");
    expect(headers.get("ratelimit-remaining")).toBe("11");
    expect(headers.get("ratelimit-reset")).toBe("61");
    expect(headers.get("retry-after")).toBeNull();
  });

  it("命中限流时附带 Retry-After", () => {
    const headers = new Headers();
    writeRateLimitHeaders(headers, 10, 60_000, 1_000, 0, 7);
    expect(headers.get("ratelimit-remaining")).toBe("0");
    expect(headers.get("retry-after")).toBe("7");
  });

  it("无响应头上下文时静默跳过（不抛）", () => {
    expect(() => writeRateLimitHeaders(undefined, 10, 60_000, 1_000, 9)).not.toThrow();
  });
});
