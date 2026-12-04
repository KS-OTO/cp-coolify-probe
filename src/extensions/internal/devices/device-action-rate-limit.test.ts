import { ORPCError } from "@orpc/server";

/**
 * 设备动作限流单测（APP `02_设备与邀请.md:257`：5 次/分钟/主体）。
 *
 * 与心跳/同意限流共用底层窗口实现，但额度（5）与子码必须独立，
 * 端侧据此把「设备台账动作限流」与「心跳/统计限流」分开倒计时。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import {
  assertDeviceActionRateLimit,
  DEVICE_ACTION_RATE_LIMIT,
  DEVICE_ACTION_RATE_LIMITED_CODE,
  DEVICE_ACTION_RATE_WINDOW_MS,
  resetDeviceActionRateLimit,
} from "./device-action-rate-limit";

beforeEach(() => {
  resetDeviceActionRateLimit();
});

/**
 * 打满额度（不抛出）。
 *
 * @param subject - 主体键
 * @param now - 起点时间
 */
function exhaust(subject: string, now: number): void {
  for (let i = 0; i < DEVICE_ACTION_RATE_LIMIT; i += 1) {
    assertDeviceActionRateLimit(subject, now + i);
  }
}

describe("assertDeviceActionRateLimit", () => {
  it("额度为 5：第 6 次抛 RATE_LIMITED 且带设备动作子码", () => {
    expect(DEVICE_ACTION_RATE_LIMIT).toBe(5);
    exhaust("acct:acc_1", 1_000);
    const error = (() => {
      try {
        assertDeviceActionRateLimit("acct:acc_1", 1_000 + DEVICE_ACTION_RATE_LIMIT);
        return null;
      } catch (thrown) {
        return thrown as ORPCError<string, { code: string; retryAfter: number }>;
      }
    })();

    expect(error).toBeInstanceOf(ORPCError);
    expect(error?.code).toBe("RATE_LIMITED");
    expect(error?.data.code).toBe(DEVICE_ACTION_RATE_LIMITED_CODE);
    expect(error?.data.retryAfter).toBeGreaterThan(0);
  });

  it("窗口滑出后额度恢复", () => {
    exhaust("acct:acc_2", 1_000);
    expect(() => assertDeviceActionRateLimit("acct:acc_2", 1_000 + DEVICE_ACTION_RATE_WINDOW_MS + 1)).not.toThrow();
  });

  it("账号与设备分桶互不影响", () => {
    exhaust("acct:acc_3", 1_000);
    expect(() => assertDeviceActionRateLimit("dev:dev_1", 1_000)).not.toThrow();
  });

  it("写 RateLimit-* 头：放行时剩 4，命中时为 0 且带 Retry-After", () => {
    const headers = new Headers();
    assertDeviceActionRateLimit("acct:acc_4", 5_000, headers);
    expect(headers.get("ratelimit-limit")).toBe(String(DEVICE_ACTION_RATE_LIMIT));
    expect(headers.get("ratelimit-remaining")).toBe(String(DEVICE_ACTION_RATE_LIMIT - 1));

    const limited = new Headers();
    exhaust("acct:acc_5", 10_000);
    expect(() => assertDeviceActionRateLimit("acct:acc_5", 10_000 + DEVICE_ACTION_RATE_LIMIT, limited)).toThrow();
    expect(limited.get("ratelimit-remaining")).toBe("0");
    expect(Number(limited.get("retry-after"))).toBeGreaterThan(0);
  });
});
