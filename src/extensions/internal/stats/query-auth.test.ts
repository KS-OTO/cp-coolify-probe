/**
 * 统计查询/删桶的调用方裁决单测（P3-02）：视角合法性、归属、同意与匿名门槛。
 *
 * 关键断言：越权与不存在同为 403 `EC-29`（不泄露存在性）；设备令牌不可查账号视角；
 * 防护方案视角强制抑制明细（`suppressed=policyScope`）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

/** 授权数据替身 */
const state = {
  consent: null as { state: "granted" | "revoked"; consentEpoch: number } | null,
  devices: new Map<string, Record<string, unknown>>(),
  policies: new Map<string, { policyId: string; accountId: string }>(),
  consented: [] as string[],
};

mock.module("@/data/consent", () => ({
  readStatsConsent: async () => state.consent,
  listConsentedDeviceIds: async () => state.consented,
}));

mock.module("@/data/devices", () => ({
  readDevice: async (deviceId: string) => state.devices.get(deviceId) ?? null,
}));

mock.module("@/data/policies", () => ({
  readPolicy: async (policyId: string) => state.policies.get(policyId) ?? null,
}));

mock.module("@/data/stats-purge", () => ({
  purgeOwnerKey: (accountId: string | null, deviceId: string | null) =>
    accountId === null ? `dev:${deviceId ?? "unknown"}` : `acct:${accountId}`,
}));

const { isMasterCaller, purgeInProgress, resolveQueryScope, unauthorized } = await import("./query-auth");

/** 设备行 */
function device(
  deviceId: string,
  overrides: Partial<{ accountId: string | null; role: string; status: string }> = {},
): Record<string, unknown> {
  return {
    deviceId,
    accountId: overrides.accountId === undefined ? "usr_1" : overrides.accountId,
    name: "设备",
    platform: "android",
    role: overrides.role ?? "member",
    status: overrides.status ?? "active",
    publicKeySpki: null,
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
  };
}

/** 账号令牌调用方 */
function appCaller(deviceId: string | null = null) {
  return {
    app: { userId: "usr_1", deviceId },
    device: null,
  };
}

/** 设备令牌调用方 */
function deviceCaller(deviceId: string, accountId: string | null = "usr_1") {
  return { app: null, device: { deviceId, accountId } };
}

/** 取错误码 */
function codeOf(error: unknown): string {
  return (error as { code?: string }).code ?? "";
}

beforeEach(() => {
  state.consent = { state: "granted", consentEpoch: 3 };
  state.devices = new Map([
    ["dev_1", device("dev_1")],
    ["dev_2", device("dev_2")],
    ["dev_x", device("dev_x", { accountId: "usr_2" })],
    ["dev_gone", device("dev_gone", { status: "removed" })],
  ]);
  state.policies = new Map([["pol_1", { policyId: "pol_1", accountId: "usr_1" }]]);
  state.consented = ["dev_1", "dev_2"];
});

describe("统计查询视角裁决", () => {
  it("设备视角：缺省取本机，已同意则放行", async () => {
    const resolved = await resolveQueryScope(deviceCaller("dev_1"), { scope: "device" });
    expect(resolved.scope).toBe("device");
    expect(resolved.deviceIds).toEqual(["dev_1"]);
    expect(resolved.deviceCount).toBe(1);
    expect(resolved.consentedDeviceCount).toBe(1);
    expect(resolved.suppressed).toBeNull();
    expect(resolved.ownerKey).toBe("acct:usr_1");
  });

  it("设备视角：本机未同意 → 403 EC-67（只带计数，不含设备标识）", async () => {
    state.consent = null;
    let caught: unknown;
    try {
      await resolveQueryScope(deviceCaller("dev_1"), { scope: "device" });
    } catch (error) {
      caught = error;
    }
    expect(codeOf(caught)).toBe("EC-67");
    expect((caught as { data?: unknown }).data).toEqual({
      consentedDeviceCount: 0,
      reason: "not_consented",
    });
  });

  it("设备视角：查他机必须属本账号（跨账号与不存在同为 EC-29）", async () => {
    const ok = await resolveQueryScope(appCaller("dev_1"), { scope: "device", deviceId: "dev_2" });
    expect(ok.deviceIds).toEqual(["dev_2"]);

    for (const target of ["dev_x", "dev_missing", "dev_gone"]) {
      let caught: unknown;
      try {
        await resolveQueryScope(appCaller("dev_1"), { scope: "device", deviceId: target });
      } catch (error) {
        caught = error;
      }
      expect(codeOf(caught)).toBe("EC-29");
    }
  });

  it("设备令牌不可查询账号视角", async () => {
    let caught: unknown;
    try {
      await resolveQueryScope(deviceCaller("dev_1"), { scope: "account" });
    } catch (error) {
      caught = error;
    }
    expect(codeOf(caught)).toBe("EC-29");
  });

  it("防护方案视角：缺 policyId → 400 EC-54，且 data.fields 指出字段", async () => {
    let caught: unknown;
    try {
      await resolveQueryScope(appCaller(), { scope: "policy" });
    } catch (error) {
      caught = error;
    }
    expect(codeOf(caught)).toBe("EC-54");
    expect((caught as { data?: { fields?: string[] } }).data?.fields).toEqual(["policyId"]);
  });

  it("防护方案视角：属本账号则强制抑制明细，设备集合取已同意设备", async () => {
    const resolved = await resolveQueryScope(appCaller(), { scope: "policy", policyId: "pol_1" });
    expect(resolved.suppressed).toBe("policyScope");
    expect(resolved.deviceIds).toEqual(["dev_1", "dev_2"]);
    expect(resolved.deviceCount).toBe(2);
  });

  it("防护方案视角：跨账号方案 → EC-29", async () => {
    let caught: unknown;
    try {
      await resolveQueryScope(appCaller(), { scope: "policy", policyId: "pol_2" });
    } catch (error) {
      caught = error;
    }
    expect(codeOf(caught)).toBe("EC-29");
  });

  it("账号视角：设备集合与计数取已同意设备", async () => {
    const resolved = await resolveQueryScope(appCaller(), { scope: "account" });
    expect(resolved.scope).toBe("account");
    expect(resolved.deviceIds).toEqual(["dev_1", "dev_2"]);
    expect(resolved.consentedDeviceCount).toBe(2);
    expect(resolved.suppressed).toBeNull();
    expect(resolved.ownerKey).toBe("acct:usr_1");
  });

  it("主控判定：无设备绑定即主控；绑定 member / 非 active 均非主控", async () => {
    expect(await isMasterCaller(appCaller())).toBe(true);
    expect(await isMasterCaller(appCaller("dev_1"))).toBe(false);
    state.devices.set("dev_master", device("dev_master", { role: "master" }));
    expect(await isMasterCaller(appCaller("dev_master"))).toBe(true);
    state.devices.set("dev_off", device("dev_off", { role: "master", status: "suspended" }));
    expect(await isMasterCaller(appCaller("dev_off"))).toBe(false);
    expect(await isMasterCaller(deviceCaller("dev_1"))).toBe(false);
  });

  it("错误构造器携带冻结目录码与最小数据面", () => {
    const unauthenticated = unauthorized("缺少凭证");
    expect(unauthenticated.code).toBe("EC-04");
    expect(unauthenticated.data).toEqual({});
    const pending = purgeInProgress("2026-11-24T00:00:00.000Z");
    expect(pending.code).toBe("EC-78");
    expect(pending.data).toEqual({ purgeEta: "2026-11-24T00:00:00.000Z" });
  });
});
