import { ORPCError } from "@orpc/server";

/**
 * `handleDeviceList` 单测（APP API-60）：行映射、MVP 常量、游标透传、
 * 双通道分支、频控与 no-store。路由/鉴权接线由 `procedures.test.ts` 覆盖。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DeviceListRow } from "@/data/devices-list";
import type { DevicePrincipal } from "@/server/auth/device-token";

const listDal = {
  listAccountDevices: mock(async () => ({
    items: [] as DeviceListRow[],
    nextCursor: null as string | null,
  })),
  readListedDevice: mock(async () => null as DeviceListRow | null),
  countConsentedDevices: mock(async () => 0),
  parseDeviceListCursor: mock((token: string | undefined) =>
    token === "cursor_ok" ? { lastSeenAt: new Date("2026-11-19T00:00:00.000Z"), deviceId: "dev_cursor" } : null,
  ),
};
mock.module("@/data/devices-list", () => listDal);

// 动态 import 是 bun:test 装配边界：mock.module 必须先于被测模块求值
const { handleDeviceList } = await import("./list-handler");
const { resetDeviceListRateLimit } = await import("./list-rate-limit");

/** MVP 免费档五桶（official=null 不限量；total 为有限额度合计） */
const QUOTA = {
  blacklist: { used: 0, quota: 5_000 },
  whitelist: { used: 0, quota: 1_000 },
  community: { used: 0, quota: 200 },
  official: { used: 0, quota: null },
  total: { used: 0, quota: 6_200 },
};

/** 账号通道主体 */
const APP = { userId: "u-01", deviceId: null } as const;

/** 设备令牌主体 */
const DEVICE: DevicePrincipal = {
  deviceId: "dev_01",
  accountId: "u-01",
  consentEpoch: 0,
  tokenHash: "hash_01",
};

/**
 * 设备行夹具（与读模型同形）。
 *
 * @param overrides - 覆盖字段
 * @returns 设备行
 */
function row(overrides: Partial<DeviceListRow> = {}): DeviceListRow {
  return {
    deviceId: "dev_01",
    accountId: "u-01",
    name: "Pixel",
    role: "member",
    status: "active",
    platform: "android",
    appVersion: "2.0.0",
    lastSeenAt: null,
    joinedAt: null,
    statsConsentState: "unset",
    ...overrides,
  };
}

describe("handleDeviceList", () => {
  beforeEach(() => {
    listDal.listAccountDevices.mockClear();
    listDal.readListedDevice.mockClear();
    listDal.countConsentedDevices.mockClear();
    listDal.parseDeviceListCursor.mockClear();
    listDal.listAccountDevices.mockImplementation(async () => ({ items: [], nextCursor: null }));
    listDal.readListedDevice.mockImplementation(async () => null);
    listDal.countConsentedDevices.mockImplementation(async () => 0);
    resetDeviceListRateLimit();
  });

  it("账号通道：行映射 + MVP 常量 + 游标/配额透传 + no-store", async () => {
    listDal.listAccountDevices.mockImplementationOnce(async () => ({
      items: [
        row({
          lastSeenAt: new Date("2026-11-20T00:00:00.000Z"),
          joinedAt: new Date("2026-11-01T00:00:00.000Z"),
          statsConsentState: "granted",
          deviceModel: "Pixel 9",
          deviceType: "phone",
        }),
      ],
      nextCursor: "opaque_next",
    }));
    listDal.countConsentedDevices.mockImplementationOnce(async () => 1);
    const resHeaders = new Headers();

    const result = await handleDeviceList(
      { device: null, app: { ...APP }, resHeaders },
      { include: ["consent"], limit: "1", cursor: "stale" },
    );

    expect(result.devices[0]).toEqual({
      deviceId: "dev_01",
      name: "Pixel",
      role: "member",
      status: "active",
      platform: "android",
      appVersion: "2.0.0",
      deviceModel: "Pixel 9",
      deviceType: "phone",
      lastSeenAt: "2026-11-20T00:00:00.000Z",
      capabilities: [],
      statsConsentState: "granted",
      joinedAt: "2026-11-01T00:00:00.000Z",
    });
    expect(result).toEqual({
      devices: result.devices,
      pendingJoin: [],
      invite: null,
      deviceLimit: 3,
      consentedDeviceCount: 1,
      quotaBreakdown: QUOTA,
      nextCursor: "opaque_next",
    });
    expect(listDal.listAccountDevices.mock.calls[0]?.[0]).toEqual({
      accountId: "u-01",
      limit: 1,
      includeConsent: true,
    });
    expect(resHeaders.get("cache-control")).toBe("no-store");
    expect(resHeaders.get("ratelimit-limit")).toBe("30");
  });

  it("include/limit 未传 → 全含（含 consent）+ 默认 50；合法游标透传 keyset", async () => {
    await handleDeviceList({ device: null, app: { ...APP } }, {});
    await handleDeviceList({ device: null, app: { ...APP } }, { include: ["invite"], cursor: "cursor_ok" });

    expect(listDal.listAccountDevices.mock.calls[0]?.[0]).toEqual({
      accountId: "u-01",
      limit: 50,
      includeConsent: true,
    });
    expect(listDal.listAccountDevices.mock.calls[1]?.[0]).toEqual({
      accountId: "u-01",
      limit: 50,
      includeConsent: false,
      cursor: { lastSeenAt: new Date("2026-11-19T00:00:00.000Z"), deviceId: "dev_cursor" },
    });
  });

  it("子设备：仅本机 1 行、忽略邀请项、同意计数按设备收敛", async () => {
    listDal.readListedDevice.mockImplementationOnce(async () => row({ statsConsentState: "granted" }));
    listDal.countConsentedDevices.mockImplementationOnce(async () => 1);

    const result = await handleDeviceList({ device: DEVICE, app: null }, { include: ["invite", "pendingJoin"] });

    expect(result).toMatchObject({
      pendingJoin: [],
      invite: null,
      deviceLimit: 3,
      consentedDeviceCount: 1,
      quotaBreakdown: QUOTA,
      nextCursor: null,
    });
    expect(result.devices).toHaveLength(1);
    expect(listDal.readListedDevice.mock.calls[0]).toEqual(["dev_01", false]);
    expect(listDal.countConsentedDevices.mock.calls[0]?.[0]).toEqual({ deviceId: "dev_01" });
    expect(listDal.listAccountDevices).not.toHaveBeenCalled();
  });

  it("子设备跨账号 → 403 EC-29；不存在/已移除 → 404 EC-30", async () => {
    listDal.readListedDevice.mockImplementationOnce(async () => row({ accountId: "acc_other" }));
    const forbidden = (await handleDeviceList({ device: DEVICE, app: null }, {}).catch((e: unknown) => e)) as ORPCError<
      string,
      { reason: string }
    >;
    expect(forbidden.code).toBe("EC-29");
    expect(forbidden.data.reason).toBe("account_mismatch");

    const missing = (await handleDeviceList({ device: DEVICE, app: null }, {}).catch((e: unknown) => e)) as ORPCError;
    expect(missing.code).toBe("EC-30");
  });

  it("游客 → 401 EC-03；limit 越界 → 422 EC-55 且不触库", async () => {
    const guest = (await handleDeviceList({ device: null, app: null }, {}).catch((e: unknown) => e)) as ORPCError;
    expect(guest.code).toBe("EC-03");

    const invalid = (await handleDeviceList({ device: null, app: { ...APP } }, { limit: "101" }).catch(
      (e: unknown) => e,
    )) as ORPCError<string, { field: string; reason: string }>;
    expect(invalid.code).toBe("EC-55");
    expect(invalid.data).toEqual({ field: "limit", reason: "out_of_range" });
    expect(listDal.listAccountDevices).not.toHaveBeenCalled();
  });

  it("第 31 次/分钟 → 429 RATE_LIMITED + DEVICE_LIST_RATE_LIMITED", async () => {
    const context = { device: null, app: { ...APP } };
    for (let index = 0; index < 30; index += 1) {
      await handleDeviceList(context, {});
    }

    const error = (await handleDeviceList(context, {}).catch((e: unknown) => e)) as ORPCError<
      string,
      { code: string; retryAfter: number }
    >;

    expect(error.code).toBe("RATE_LIMITED");
    expect(error.data.code).toBe("DEVICE_LIST_RATE_LIMITED");
    expect(error.data.retryAfter).toBeGreaterThan(0);
  });
});
