/**
 * 设备清单限流单测（APP API-60 §1.9：30 次/分钟）。
 *
 * 与心跳/同意限流共用窗口实现，但子码独立；账号桶与设备桶互不挤占
 * （子设备按设备维度独立计数）。
 */
import { ORPCError } from "@orpc/server";

import { beforeEach, describe, expect, it } from "bun:test";

import {
  assertDeviceListRateLimit,
  DEVICE_LIST_RATE_LIMIT,
  DEVICE_LIST_RATE_LIMITED_CODE,
  DEVICE_LIST_RATE_WINDOW_MS,
  resetDeviceListRateLimit,
} from "./list-rate-limit";

beforeEach(() => {
  resetDeviceListRateLimit();
});

/**
 * 打满额度（不抛出）。
 *
 * @param subject - 分桶主体
 * @param now - 起始时间
 */
function exhaust(subject: string, now: number): void {
  for (let i = 0; i < DEVICE_LIST_RATE_LIMIT; i += 1) {
    assertDeviceListRateLimit(subject, now + i);
  }
}

describe("assertDeviceListRateLimit", () => {
  it("额度内放行，第 31 次抛 RATE_LIMITED 且带清单子码", () => {
    exhaust("acc:a1", 1_000);
    const error = (() => {
      try {
        assertDeviceListRateLimit("acc:a1", 1_000 + DEVICE_LIST_RATE_LIMIT);
        return null;
      } catch (thrown) {
        return thrown as ORPCError<string, { code: string; retryAfter: number }>;
      }
    })();

    expect(error).toBeInstanceOf(ORPCError);
    expect(error?.code).toBe("RATE_LIMITED");
    expect(error?.data.code).toBe(DEVICE_LIST_RATE_LIMITED_CODE);
    expect(error?.data.retryAfter).toBeGreaterThan(0);
  });

  it("窗口滑出后额度恢复", () => {
    exhaust("acc:a2", 1_000);
    expect(() => assertDeviceListRateLimit("acc:a2", 1_000 + DEVICE_LIST_RATE_WINDOW_MS + 1)).not.toThrow();
  });

  it("账号桶与设备桶独立（子设备不挤占账号额度）", () => {
    exhaust("acc:a3", 1_000);
    expect(() => assertDeviceListRateLimit("dev:dev_01", 1_000)).not.toThrow();
    expect(() => assertDeviceListRateLimit("acc:a4", 1_000)).not.toThrow();
  });

  it("写 RateLimit-* 头：放行剩 29，命中为 0 且带 Retry-After", () => {
    const headers = new Headers();
    assertDeviceListRateLimit("acc:a5", 5_000, headers);
    expect(headers.get("ratelimit-limit")).toBe(String(DEVICE_LIST_RATE_LIMIT));
    expect(headers.get("ratelimit-remaining")).toBe(String(DEVICE_LIST_RATE_LIMIT - 1));

    const limited = new Headers();
    exhaust("acc:a6", 10_000);
    expect(() => assertDeviceListRateLimit("acc:a6", 10_000 + DEVICE_LIST_RATE_LIMIT, limited)).toThrow();
    expect(limited.get("ratelimit-remaining")).toBe("0");
    expect(Number(limited.get("retry-after"))).toBeGreaterThan(0);
  });
});
