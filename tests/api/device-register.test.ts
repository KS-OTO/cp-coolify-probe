/**
 * P1-04 验收矩阵（`tasks/plan.md:55`）——匿名登记 → 登录认领 → 令牌轮换。
 *
 * 走真实链路：`devicesRouter` procedures + 真实 `DeviceTokenService` +
 * 真实 `deviceAuthMiddleware`（设备令牌验签）。仅两道外部边界为替身：
 * - `../rule-data/middleware`（Casdoor JWT 直验需 JWKS，非本任务范围）
 * - 数据层三件（`@/data/devices`、`@/data/app-accounts`、`@/data/device-sessions`）
 *   → 内存实现，语义（含 `DeviceDomainError` 分支）与 drizzle 版逐条对齐，
 *   其 SQL 正确性由 `src/data/*.test.ts` 单独覆盖。
 */
import "@orpc/openapi/extensions/route";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { buildProofString, generateDeviceKeyPair, signProof } from "@/lib/contract/proof";

// ─── 替身：域错误 + 内存 DAL ─────────────────────────────

type FakeDevice = {
  deviceId: string;
  accountId: string | null;
  name: string;
  platform: string;
  role: string;
  status: "active" | "suspended" | "removed";
  publicKeySpki: string | null;
  createdAt: string;
};

type FakeLink = { linkId: string; deviceId: string; accountId: string; status: "active" | "ended"; joinedAt: Date };

class DeviceDomainError extends Error {
  public readonly code: "NOT_FOUND" | "DEVICE_STATE_FORBIDDEN" | "LINK_CONFLICT";

  constructor(code: "NOT_FOUND" | "DEVICE_STATE_FORBIDDEN" | "LINK_CONFLICT", message: string) {
    super(message);
    this.name = "DeviceDomainError";
    this.code = code;
  }
}

const state = {
  devices: new Map<string, FakeDevice>(),
  links: [] as FakeLink[],
  sessions: new Map<string, SessionRow>(),
  deviceSeq: 0,
  linkSeq: 0,
};

type SessionRow = {
  tokenHash: string;
  deviceId: string;
  accountId: string | null;
  consentEpoch: number;
  slidingExpiresAt: Date;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
};

function toRecord(row: SessionRow) {
  return { ...row };
}

mock.module("@/data/devices", () => ({
  DeviceDomainError,
  async registerDevice(input: { platform: string; deviceName: string | null; publicKeySpki: string }) {
    state.deviceSeq += 1;
    const deviceId = `dev_${String(state.deviceSeq).padStart(26, "0")}`;
    const device: FakeDevice = {
      deviceId,
      accountId: null,
      name: input.deviceName ?? `${input.platform}-device`,
      platform: input.platform,
      role: "member",
      status: "active",
      publicKeySpki: input.publicKeySpki,
      createdAt: "2026-11-20T00:00:00.000Z",
    };
    state.devices.set(deviceId, device);
    return { deviceId, createdAt: device.createdAt };
  },
  async readDevice(deviceId: string) {
    return state.devices.get(deviceId) ?? null;
  },
  async recordHeartbeat() {
    return undefined;
  },
  async claimDevice(input: { deviceId: string; accountId: string }) {
    const device = state.devices.get(input.deviceId);
    if (!device || device.status === "removed") throw new DeviceDomainError("NOT_FOUND", "设备不存在");
    if (device.status !== "active") throw new DeviceDomainError("DEVICE_STATE_FORBIDDEN", "设备状态不允许");
    const active = state.links.find((link) => link.deviceId === input.deviceId && link.status === "active");
    if (active) {
      if (active.accountId !== input.accountId) throw new DeviceDomainError("LINK_CONFLICT", "已被其他账号绑定");
      return { joinedAt: active.joinedAt, reactivated: false };
    }
    const ended = state.links.filter((link) => link.deviceId === input.deviceId);
    state.linkSeq += 1;
    state.links.push({
      linkId: `link_${String(state.linkSeq).padStart(26, "0")}`,
      deviceId: input.deviceId,
      accountId: input.accountId,
      status: "active",
      joinedAt: new Date("2026-11-20T01:00:00.000Z"),
    });
    device.accountId = input.accountId;
    return { joinedAt: new Date("2026-11-20T01:00:00.000Z"), reactivated: ended.length > 0 };
  },
  async rotateDevicePublicKey(input: { deviceId: string; publicKeySpki: string }) {
    const device = state.devices.get(input.deviceId);
    if (device) device.publicKeySpki = input.publicKeySpki;
  },
  async countActiveLinks(accountId: string) {
    return state.links.filter((link) => link.accountId === accountId && link.status === "active").length;
  },
  async readDeviceLifecycle() {
    return null;
  },
  async transitionDeviceStatus() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用设备动作");
  },
  async writeResumeCode() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用设备动作");
  },
  async clearResumeCode() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用设备动作");
  },
  async closeAccountLink() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用设备动作");
  },
}));

mock.module("@/data/device-sessions", () => ({
  createDrizzleDeviceSessionStore: () => ({
    async findByTokenHash(tokenHash: string) {
      const row = state.sessions.get(tokenHash);
      return row ? toRecord(row) : null;
    },
    async insert(record: SessionRow) {
      state.sessions.set(record.tokenHash, { ...record });
    },
    async touch(tokenHash: string, at: Date) {
      const row = state.sessions.get(tokenHash);
      if (row) row.lastSeenAt = at;
    },
    async revoke(tokenHash: string, reason: string, at: Date) {
      const row = state.sessions.get(tokenHash);
      if (row && !row.revokedAt) {
        row.revokedAt = at;
        row.revokedReason = reason;
      }
    },
  }),
}));

/** 账号通道替身（真实实现需 Casdoor JWKS；P1-03 已由 principal 矩阵覆盖） */
mock.module("../../src/extensions/internal/rule-data/middleware", () => ({
  appAuthMiddleware: os
    .$context<Record<string, unknown>>()
    .middleware(async ({ context, next }) => next({ context: { app: (context as { app?: unknown }).app ?? null } })),
  async resolveAppAuth() {
    throw new Error("本测试不使用账号通道");
  },
}));

// 替身必须先于被测模块装配
const { devicesRouter } = await import("@/extensions/internal/devices/procedures");

// ─── 工具 ────────────────────────────────────────────────

const KEY = generateDeviceKeyPair();
const KEY2 = generateDeviceKeyPair();

function registerBody(publicKey: string) {
  return JSON.stringify({ platform: "android", appVersion: null, deviceName: null, publicKey });
}

function proofFor(options: {
  path: string;
  purpose: "devices:register" | "devices:renew";
  body: string;
  privateKey: string;
}) {
  const nonce = crypto.randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const message = buildProofString({ method: "POST", ...options, nonce, timestamp });
  return { nonce, timestamp, signature: signProof(options.privateKey, message) };
}

function resetState() {
  state.devices.clear();
  state.links.length = 0;
  state.sessions.clear();
  state.deviceSeq = 0;
  state.linkSeq = 0;
  delete (globalThis as unknown as { __devicesRuntime?: unknown }).__devicesRuntime;
}

beforeEach(() => {
  resetState();
});

// ─── 验收 ────────────────────────────────────────────────

describe("P1-04 验收：匿名登记", () => {
  it("register 201，响应含一次性 deviceToken；后续台账读不回令牌", async () => {
    const body = registerBody(KEY.publicKey);
    const input = {
      platform: "android" as const,
      publicKey: KEY.publicKey,
      deviceProof: proofFor({
        path: "/api/v1/devices/register",
        purpose: "devices:register",
        body,
        privateKey: KEY.privateKey,
      }),
    };
    const result = await call(devicesRouter.register, input, {
      context: { headers: new Headers(), ip: "10.1.1.1", requestId: "req-1" },
    });

    expect(result.deviceId.startsWith("dev_")).toBe(true);
    expect(result.deviceToken.value.startsWith("dst_")).toBe(true);
    // 台账里只有 hash，没有明文令牌
    const rows = [...state.sessions.values()];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toContain(result.deviceToken.value);
    expect(state.devices.get(result.deviceId)?.accountId).toBeNull();
  });
});

describe("P1-04 验收：登录后认领", () => {
  async function registerDevice(): Promise<string> {
    const body = registerBody(KEY.publicKey);
    const result = await call(
      devicesRouter.register,
      {
        platform: "android" as const,
        publicKey: KEY.publicKey,
        deviceProof: proofFor({
          path: "/api/v1/devices/register",
          purpose: "devices:register",
          body,
          privateKey: KEY.privateKey,
        }),
      },
      { context: { headers: new Headers(), ip: "10.1.1.2", requestId: "req-2" } },
    );
    return result.deviceId;
  }

  it("claim 后恰 1 条 active 关联；重复 claim 200 且 joinedAt 不变", async () => {
    const deviceId = await registerDevice();
    const context = {
      app: { userId: "u-1", deviceId },
      headers: new Headers({ authorization: "Bearer jwt" }),
      ip: "10.1.1.2",
      requestId: "req-3",
    };

    const first = await call(devicesRouter.claim, { deviceId }, { context });
    const second = await call(devicesRouter.claim, { deviceId }, { context });

    expect(first.reactivated).toBe(false);
    expect(second.joinedAt).toBe(first.joinedAt);
    const active = state.links.filter((link) => link.deviceId === deviceId && link.status === "active");
    expect(active).toHaveLength(1);
    expect(active[0]!.accountId).toBe("u-1");
    expect(state.devices.get(deviceId)?.accountId).toBe("u-1");
  });
});

describe("P1-04 验收：换钥", () => {
  async function registered() {
    const body = registerBody(KEY.publicKey);
    const result = await call(
      devicesRouter.register,
      {
        platform: "android" as const,
        publicKey: KEY.publicKey,
        deviceProof: proofFor({
          path: "/api/v1/devices/register",
          purpose: "devices:register",
          body,
          privateKey: KEY.privateKey,
        }),
      },
      { context: { headers: new Headers(), ip: "10.1.1.3", requestId: "req-4" } },
    );
    return { deviceId: result.deviceId, token: result.deviceToken.value };
  }

  it("无旧私钥签名换公钥 → 403（EC-29 对位），公钥不变", async () => {
    const { deviceId, token } = await registered();
    const body = JSON.stringify({ newPublicKey: KEY2.publicKey });
    const error = await call(
      devicesRouter.renew,
      {
        deviceId,
        newPublicKey: KEY2.publicKey,
        deviceProof: proofFor({
          path: `/api/v1/devices/${deviceId}/token:renew`,
          purpose: "devices:renew",
          body,
          privateKey: KEY2.privateKey,
        }),
      },
      { context: { headers: new Headers({ authorization: `Bearer ${token}` }), ip: "10.1.1.3", requestId: "req-5" } },
    ).catch((e: unknown) => e);

    expect((error as ORPCError).code).toBe("EC-29");
    expect(state.devices.get(deviceId)?.publicKeySpki).toBe(KEY.publicKey);
  });

  it("旧令牌轮换后立即失效（旧令牌再请求 → 401）", async () => {
    const { deviceId, token } = await registered();
    const renewPath = `/api/v1/devices/${deviceId}/token:renew`;
    const validated = await call(
      devicesRouter.renew,
      {
        deviceId,
        deviceProof: proofFor({
          path: renewPath,
          purpose: "devices:renew",
          body: JSON.stringify({ newPublicKey: null }),
          privateKey: KEY.privateKey,
        }),
      },
      { context: { headers: new Headers({ authorization: `Bearer ${token}` }), ip: "10.1.1.3", requestId: "req-6" } },
    );
    expect(validated.deviceToken.value.startsWith("dst_")).toBe(true);
    expect(validated.deviceToken.value).not.toBe(token);

    const replayError = await call(
      devicesRouter.renew,
      {
        deviceId,
        deviceProof: proofFor({
          path: renewPath,
          purpose: "devices:renew",
          body: JSON.stringify({ newPublicKey: null }),
          privateKey: KEY.privateKey,
        }),
      },
      { context: { headers: new Headers({ authorization: `Bearer ${token}` }), ip: "10.1.1.3", requestId: "req-7" } },
    ).catch((e: unknown) => e);
    expect((replayError as ORPCError).code).toBe("EC-04");
  });
});
