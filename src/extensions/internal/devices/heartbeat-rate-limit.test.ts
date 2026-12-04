import { ORPCError } from "@orpc/server";

/**
 * 心跳限流单测（APP API-62：12 次/分钟/设备）。
 *
 * 覆盖额度边界、窗口滑出、设备隔离与响应头，确保 429 语义稳定且可被端侧区分。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import {
  assertHeartbeatRateLimit,
  HEARTBEAT_RATE_LIMIT,
  HEARTBEAT_RATE_LIMITED_CODE,
  HEARTBEAT_RATE_WINDOW_MS,
  resetHeartbeatRateLimit,
} from "./heartbeat-rate-limit";

beforeEach(() => {
  resetHeartbeatRateLimit();
});

/** 连续打满额度（不抛出） */
function exhaust(deviceId: string, now: number): void {
  for (let i = 0; i < HEARTBEAT_RATE_LIMIT; i += 1) {
    assertHeartbeatRateLimit(deviceId, now + i);
  }
}

describe("assertHeartbeatRateLimit", () => {
  it("额度内放行，第 13 次抛 RATE_LIMITED 且带子码与 retryAfter", () => {
    exhaust("dev_1", 1_000);
    const error = (() => {
      try {
        assertHeartbeatRateLimit("dev_1", 1_000 + HEARTBEAT_RATE_LIMIT);
        return null;
      } catch (thrown) {
        return thrown as ORPCError<string, { code: string; retryAfter: number }>;
      }
    })();

    expect(error).toBeInstanceOf(ORPCError);
    expect(error?.code).toBe("RATE_LIMITED");
    expect(error?.data.code).toBe(HEARTBEAT_RATE_LIMITED_CODE);
    expect(error?.data.retryAfter).toBeGreaterThan(0);
  });

  it("窗口滑出后额度恢复", () => {
    exhaust("dev_2", 1_000);
    expect(() => assertHeartbeatRateLimit("dev_2", 1_000 + HEARTBEAT_RATE_WINDOW_MS + 1)).not.toThrow();
  });

  it("按设备分桶：另一设备不受影响", () => {
    exhaust("dev_3", 1_000);
    expect(() => assertHeartbeatRateLimit("dev_other", 1_000)).not.toThrow();
  });

  it("写标准 RateLimit-* 与 Retry-After 响应头", () => {
    const headers = new Headers();
    assertHeartbeatRateLimit("dev_4", 5_000, headers);
    expect(headers.get("ratelimit-limit")).toBe(String(HEARTBEAT_RATE_LIMIT));
    expect(headers.get("ratelimit-remaining")).toBe(String(HEARTBEAT_RATE_LIMIT - 1));
    expect(headers.get("ratelimit-reset")).toBe(String(Math.ceil((5_000 + HEARTBEAT_RATE_WINDOW_MS) / 1000)));

    exhaust("dev_5", 5_000);
    const overflow = new Headers();
    expect(() => assertHeartbeatRateLimit("dev_5", 5_000 + HEARTBEAT_RATE_LIMIT, overflow)).toThrow();
    expect(overflow.get("retry-after")).toBeTruthy();
  });
});
