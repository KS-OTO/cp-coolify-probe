/**
 * 滑动窗口限流器测试。
 *
 * 用户故事（#96/#90 配套）：窗口内超限拒绝、滑动恢复、键相互隔离。
 */
import { describe, expect, it } from "bun:test";

import { SlidingWindowRateLimiter } from "./rate-limit";

describe("SlidingWindowRateLimiter", () => {
  it("窗口内第 N+1 次拒绝", () => {
    const limiter = new SlidingWindowRateLimiter(3, 60_000);
    expect(limiter.allow("k")).toBe(true);
    expect(limiter.allow("k")).toBe(true);
    expect(limiter.allow("k")).toBe(true);
    expect(limiter.allow("k")).toBe(false);
  });

  it("键相互隔离", () => {
    const limiter = new SlidingWindowRateLimiter(1, 60_000);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("b")).toBe(true);
    expect(limiter.allow("a")).toBe(false);
  });

  it("滑动窗口过期后恢复配额（注入确定性时钟，无真实定时器）", () => {
    let now = 1_000;
    const limiter = new SlidingWindowRateLimiter(1, 30, () => now);
    expect(limiter.allow("k")).toBe(true);
    expect(limiter.allow("k")).toBe(false);
    now = 1_031;
    expect(limiter.allow("k")).toBe(true);
  });
});
