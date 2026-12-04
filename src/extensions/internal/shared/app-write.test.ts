/**
 * App 写接口公共件单测（P2-02）：字段错误、幂等键、频控与主控校验。
 *
 * 三个 App 写域共用这套骨架，任何一处回归都会同时影响策略、条目、网络策略。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { Context } from "@/server/context";

const deviceDal = {
  readDevice: mock(async (_deviceId: string): Promise<unknown> => null),
};

mock.module("@/data/devices", () => deviceDal);

const { invalidField, rateLimited, requireIdempotencyKey, requireMasterAccount, takeRateLimit } =
  await import("./app-write");
const { RateLimitExceeded, createSlidingWindowLimiter, writeRateLimitHeaders } =
  await import("@/lib/contract/rate-limit");

const CODES = {
  notAuthenticated: "EC-03",
  forbidden: "EC-29",
  invalidField: "EC-55",
  replay: "EC-98",
  rateLimited: "RATE_LIMITED",
} as const;

/** 构造最小上下文 */
function context(app?: { userId: string; deviceId: string | null }): Context {
  return {
    headers: new Headers(),
    ...(app === undefined ? {} : { app }),
  } as unknown as Context;
}

beforeEach(() => {
  deviceDal.readDevice.mockReset();
  deviceDal.readDevice.mockImplementation(async () => null);
});

describe("invalidField", () => {
  it("无 reason 时只带 field", () => {
    const error = invalidField(CODES.invalidField, "name");
    expect(error.code).toBe("EC-55");
    expect(error.data).toEqual({ field: "name" });
  });

  it("有 reason 时带 field + reason", () => {
    const error = invalidField(CODES.invalidField, "policyId", "archived");
    expect(error.data).toEqual({ field: "policyId", reason: "archived" });
  });
});

describe("requireIdempotencyKey", () => {
  const valid = "0192f0c0-0000-7000-8000-000000000000";

  it("合法 UUIDv7 返回小写键", () => {
    const headers = new Headers({ "Idempotency-Key": valid.toUpperCase() });
    expect(requireIdempotencyKey(CODES, headers)).toBe(valid);
  });

  it("缺失或非 v7 → 422 EC-55", () => {
    for (const headers of [new Headers(), new Headers({ "Idempotency-Key": "not-a-uuid" })]) {
      const error = (() => {
        try {
          requireIdempotencyKey(CODES, headers);
        } catch (thrown) {
          return thrown as { code: string; data?: { field?: string } };
        }
        return undefined;
      })();
      expect(error?.code).toBe("EC-55");
      expect(error?.data?.field).toBe("Idempotency-Key");
    }
  });
});

describe("takeRateLimit", () => {
  it("额度内写节流头（remaining 已扣减）", () => {
    const limiter = createSlidingWindowLimiter({ limit: 2, windowMs: 60_000 });
    const headers = new Headers();
    takeRateLimit(limiter, CODES, "acc_1", headers);
    expect(headers.get("ratelimit-limit")).toBe("2");
    expect(headers.get("ratelimit-remaining")).toBe("1");
  });

  it("超限 → 429 + data.retryAfter + Retry-After 头", () => {
    const limiter = createSlidingWindowLimiter({ limit: 1, windowMs: 60_000 });
    const headers = new Headers();
    takeRateLimit(limiter, CODES, "acc_1", headers);
    const error = (() => {
      try {
        takeRateLimit(limiter, CODES, "acc_1", headers);
      } catch (thrown) {
        return thrown as { code: string; data?: { retryAfter?: number } };
      }
      return undefined;
    })();
    expect(error?.code).toBe("RATE_LIMITED");
    expect(error?.data?.retryAfter ?? 0).toBeGreaterThan(0);
    expect(headers.get("retry-after")).not.toBeNull();
    expect(headers.get("ratelimit-remaining")).toBe("0");
  });

  it("缺 response headers 时不写头也不抛（仍计数）", () => {
    const limiter = createSlidingWindowLimiter({ limit: 1, windowMs: 60_000 });
    expect(() => takeRateLimit(limiter, CODES, "acc_1", undefined)).not.toThrow();
    expect(() => takeRateLimit(limiter, CODES, "acc_1", undefined)).toThrow();
  });
});

describe("rateLimited / writeRateLimitHeaders", () => {
  it("无 headers 时只构造错误", () => {
    const error = rateLimited(CODES, new RateLimitExceeded(5, 30, 60_000), undefined);
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.data).toEqual({ retryAfter: 30 });
  });

  it("有 headers 时补写节流信息", () => {
    const headers = new Headers();
    writeRateLimitHeaders(headers, 5, 60_000, Date.now(), 0, 30);
    expect(headers.get("ratelimit-limit")).toBe("5");
    expect(headers.get("retry-after")).toBe("30");
  });
});

describe("requireMasterAccount", () => {
  it("无账号通道 → 401 EC-03", async () => {
    await expect(requireMasterAccount(context(), CODES)).rejects.toMatchObject({ code: "EC-03" });
    expect(deviceDal.readDevice).not.toHaveBeenCalled();
  });

  it("设备绑定但非主控（member / 非 active / 不存在）→ 403 EC-29", async () => {
    for (const device of [{ status: "active", role: "member" }, { status: "suspended", role: "master" }, null]) {
      deviceDal.readDevice.mockImplementation(async () => device);
      await expect(requireMasterAccount(context({ userId: "u-1", deviceId: "dev_1" }), CODES)).rejects.toMatchObject({
        code: "EC-29",
      });
    }
  });

  it("主控设备放行并返回 users.id", async () => {
    deviceDal.readDevice.mockImplementation(async () => ({ status: "active", role: "master" }));
    await expect(requireMasterAccount(context({ userId: "u-1", deviceId: "dev_1" }), CODES)).resolves.toBe("u-1");
    expect(deviceDal.readDevice).toHaveBeenCalledWith("dev_1");
  });

  it("无设备绑定的账号通道视为主控并返回 users.id", async () => {
    await expect(requireMasterAccount(context({ userId: "u-1", deviceId: null }), CODES)).resolves.toBe("u-1");
    expect(deviceDal.readDevice).not.toHaveBeenCalled();
  });
});
