/**
 * /api/v1 读端点 per-token 限流测试（Phase 7）。
 *
 * 覆盖：分桶键（仅 users.id，忽略可轮换 deviceId）、100 次/分钟额度、
 * 跨窗口恢复、不同用户互不挤占、失败码稳定。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { RULE_DATA_READ_RATE_LIMIT, RULE_DATA_READ_WINDOW_MS } from "./quota";
import {
  RULE_DATA_READ_RATE_LIMITED_CODE,
  assertReadRateLimit,
  buildReadRateLimitKey,
  resetReadRateLimitState,
} from "./read-rate-limit";

/** 同一 token 的稳定身份 */
const identity = { userId: "sub-1", deviceId: "dev-1" };

beforeEach(() => {
  resetReadRateLimitState();
});

describe("buildReadRateLimitKey", () => {
  it("仅以 users.id 为桶键，忽略可轮换的 deviceId", () => {
    expect(buildReadRateLimitKey(identity)).toBe("sub-1");
    expect(buildReadRateLimitKey({ userId: "sub-1", deviceId: null })).toBe("sub-1");
  });
});

describe("assertReadRateLimit", () => {
  it("窗口内前 100 次放行，第 101 次抛稳定 429 码", () => {
    for (let index = 0; index < RULE_DATA_READ_RATE_LIMIT; index += 1) {
      expect(() => assertReadRateLimit(identity, 1_000)).not.toThrow();
    }
    let caught: unknown;
    try {
      assertReadRateLimit(identity, 1_000);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({
      code: "RATE_LIMITED",
      data: { code: RULE_DATA_READ_RATE_LIMITED_CODE },
    });
  });

  it("窗口滑过后额度恢复", () => {
    const start = 10_000;
    for (let index = 0; index < RULE_DATA_READ_RATE_LIMIT; index += 1) {
      assertReadRateLimit(identity, start);
    }
    expect(() => assertReadRateLimit(identity, start + RULE_DATA_READ_WINDOW_MS)).not.toThrow();
  });

  it("同一用户换 deviceId 不能绕过额度；不同用户独立计数", () => {
    for (let index = 0; index < RULE_DATA_READ_RATE_LIMIT; index += 1) {
      assertReadRateLimit(identity, 2_000);
    }
    expect(() => assertReadRateLimit({ userId: "sub-1", deviceId: "dev-2" }, 2_000)).toThrow();
    expect(() => assertReadRateLimit({ userId: "sub-2", deviceId: "dev-1" }, 2_000)).not.toThrow();
  });

  it("桶数量超上限触发过期清理（不误删窗口内桶）", () => {
    resetReadRateLimitState();
    const now = 5_000;
    for (let index = 0; index < 5_001; index += 1) {
      assertReadRateLimit({ userId: `sub-${index}`, deviceId: null }, now);
    }
    expect(() => assertReadRateLimit({ userId: "sub-0", deviceId: null }, now)).not.toThrow();
    expect(() => assertReadRateLimit({ userId: "sub-0", deviceId: null }, now + 120_000)).not.toThrow();
  });

  it("resetReadRateLimitState 清空计数（测试隔离）", () => {
    for (let index = 0; index < RULE_DATA_READ_RATE_LIMIT; index += 1) {
      assertReadRateLimit(identity, 3_000);
    }
    resetReadRateLimitState();
    expect(() => assertReadRateLimit(identity, 3_000)).not.toThrow();
  });

  it("写 RateLimit-* 响应头；超限追加 Retry-After", () => {
    const headers = new Headers();
    assertReadRateLimit(identity, 4_000, headers);
    expect(headers.get("ratelimit-limit")).toBe(String(RULE_DATA_READ_RATE_LIMIT));
    expect(headers.get("ratelimit-remaining")).toBe(String(RULE_DATA_READ_RATE_LIMIT));
    expect(headers.get("ratelimit-reset")).toBeTruthy();

    const blockedHeaders = new Headers();
    for (let index = 1; index < RULE_DATA_READ_RATE_LIMIT; index += 1) {
      assertReadRateLimit(identity, 4_000);
    }
    expect(() => assertReadRateLimit(identity, 4_000, blockedHeaders)).toThrow();
    expect(Number(blockedHeaders.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });
});
