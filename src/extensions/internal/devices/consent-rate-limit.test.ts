import { ORPCError } from "@orpc/server";

/**
 * 同意写入限流单测（APP API-75 V-75-10：10 次/分钟/设备）。
 *
 * 与心跳限流共用底层窗口实现，但子码与响应头必须独立，
 * 端侧据此把「统计写入限流」与「心跳限流」分开倒计时。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import {
  assertConsentRateLimit,
  CONSENT_RATE_LIMIT,
  CONSENT_RATE_LIMITED_CODE,
  CONSENT_RATE_WINDOW_MS,
  resetConsentRateLimit,
} from "./consent-rate-limit";

beforeEach(() => {
  resetConsentRateLimit();
});

/** 打满额度（不抛出） */
function exhaust(deviceId: string, now: number): void {
  for (let i = 0; i < CONSENT_RATE_LIMIT; i += 1) {
    assertConsentRateLimit(deviceId, now + i);
  }
}

describe("assertConsentRateLimit", () => {
  it("额度内放行，第 11 次抛 RATE_LIMITED 且带同意子码", () => {
    exhaust("dev_1", 1_000);
    const error = (() => {
      try {
        assertConsentRateLimit("dev_1", 1_000 + CONSENT_RATE_LIMIT);
        return null;
      } catch (thrown) {
        return thrown as ORPCError<string, { code: string; retryAfter: number }>;
      }
    })();

    expect(error).toBeInstanceOf(ORPCError);
    expect(error?.code).toBe("RATE_LIMITED");
    expect(error?.data.code).toBe(CONSENT_RATE_LIMITED_CODE);
    expect(error?.data.retryAfter).toBeGreaterThan(0);
  });

  it("窗口滑出后额度恢复", () => {
    exhaust("dev_2", 1_000);
    expect(() => assertConsentRateLimit("dev_2", 1_000 + CONSENT_RATE_WINDOW_MS + 1)).not.toThrow();
  });

  it("按设备分桶：另一设备不受影响", () => {
    exhaust("dev_3", 1_000);
    expect(() => assertConsentRateLimit("dev_other", 1_000)).not.toThrow();
  });

  it("写 RateLimit-* 头：放行时剩 9，命中时为 0 且带 Retry-After", () => {
    const headers = new Headers();
    assertConsentRateLimit("dev_4", 5_000, headers);
    expect(headers.get("ratelimit-limit")).toBe(String(CONSENT_RATE_LIMIT));
    expect(headers.get("ratelimit-remaining")).toBe(String(CONSENT_RATE_LIMIT - 1));

    const limited = new Headers();
    exhaust("dev_5", 10_000);
    expect(() => assertConsentRateLimit("dev_5", 10_000 + CONSENT_RATE_LIMIT, limited)).toThrow();
    expect(limited.get("ratelimit-remaining")).toBe("0");
    expect(Number(limited.get("retry-after"))).toBeGreaterThan(0);
  });
});
