/**
 * P1-05 验收矩阵（`tasks/plan.md` API-62 心跳）——真实 procedures + 真实
 * `DeviceTokenService`/`deviceAuthMiddleware`，仅数据层与 JWT 通道为替身。
 *
 * 覆盖 APP `02_设备与邀请.md` API-62 的硬约束：
 * - 时钟偏差 240s / 310s **均回 200**，只用 `clockSkewSeconds` 回传（不返回 EC-36）
 * - 缺 `X-Client-Timestamp` → 400 `EC-54` 且 `data.field` 指明头名
 * - 同分钟同体二次请求只写一次库（分钟自然幂等）
 * - suspended → 403 `EC-29`；开关来自 `feature_flags` 布尔值
 */
import "@orpc/openapi/extensions/route";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import {
  HEARTBEAT_RATE_LIMIT,
  HEARTBEAT_RATE_LIMITED_CODE,
  resetHeartbeatRateLimit,
} from "@/extensions/internal/devices/heartbeat-rate-limit";
import { buildProofString, generateDeviceKeyPair, signProof } from "@/lib/contract/proof";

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
  sessions: new Map<string, SessionRow>(),
  heartbeatWrites: 0,
  deviceSeq: 0,
};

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
    state.heartbeatWrites += 1;
    return undefined;
  },
  async claimDevice() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用 claim");
  },
  async rotateDevicePublicKey() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用轮换");
  },
  async countActiveLinks() {
    return 0;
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

mock.module("@/data/feature-flags", () => ({
  async readBooleanFeatureFlags() {
    return { statsAggregateEnabled: true, statsUplinkEnabled: true };
  },
}));
mock.module("@/data/device-sessions", () => ({
  createDrizzleDeviceSessionStore: () => ({
    async findByTokenHash(tokenHash: string) {
      const row = state.sessions.get(tokenHash);
      return row ? { ...row } : null;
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

const KEY = generateDeviceKeyPair();

/** 登记 body 的稳定序列化（与 procedure 同构） */
function registerBody() {
  return JSON.stringify({
    platform: "android",
    appVersion: null,
    deviceName: null,
    publicKey: KEY.publicKey,
  });
}

/** 走一遍匿名登记拿设备令牌（真实验签；ip 唯一化避开 3 次/分钟进程内频控） */
async function registerDevice(ip: string): Promise<string> {
  const nonce = crypto.randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signProof(
    KEY.privateKey,
    buildProofString({
      method: "POST",
      path: "/api/v1/devices/register",
      purpose: "devices:register",
      body: registerBody(),
      nonce,
      timestamp,
    }),
  );
  const result = await call(
    devicesRouter.register,
    {
      platform: "android" as const,
      publicKey: KEY.publicKey,
      deviceProof: { nonce, timestamp, signature },
    },
    { context: { ip, headers: new Headers(), requestId: "req-1" } },
  );
  return result.deviceToken.value;
}

/** 心跳入参（appVersion 唯一化，避免分钟缓存跨用例命中） */
function heartbeatInput(appVersion: string) {
  return {
    appVersion,
    platform: "android" as const,
    capabilities: ["rule-set"],
    protectionState: "on" as const,
    resolutionMode: "system" as const,
  };
}

/** 带设备令牌与端侧时钟头的心跳 context */
function heartbeatContext(token: string, offsetSeconds: number | null) {
  const headers = new Headers({ authorization: `Bearer ${token}` });
  if (offsetSeconds !== null) {
    headers.set("x-client-timestamp", new Date(Date.now() + offsetSeconds * 1000).toISOString());
  }
  return { headers, ip: "10.0.0.1", requestId: "req-1" };
}

beforeEach(() => {
  state.devices.clear();
  state.sessions.clear();
  state.heartbeatWrites = 0;
  state.deviceSeq = 0;
  resetHeartbeatRateLimit();
  delete (globalThis as unknown as { __devicesRuntime?: unknown }).__devicesRuntime;
});

describe("P1-05 验收：心跳（API-62 代理）", () => {
  it("偏差 240s 与 310s 均回 200，只用 clockSkewSeconds 表达偏差", async () => {
    const token = await registerDevice("10.0.2.1");

    const fast = await call(devicesRouter.heartbeat, heartbeatInput("2.0.1-fast"), {
      context: heartbeatContext(token, 240),
    });
    expect(Math.abs(fast.clockSkewSeconds + 240)).toBeLessThanOrEqual(2);
    expect(fast.featureFlags).toEqual({ statsAggregateEnabled: true, statsUplinkEnabled: true });

    const slow = await call(devicesRouter.heartbeat, heartbeatInput("2.0.1-slow"), {
      context: heartbeatContext(token, -310),
    });
    expect(Math.abs(slow.clockSkewSeconds - 310)).toBeLessThanOrEqual(2);
  });

  it("缺 X-Client-Timestamp → 400 EC-54，data.field 指明头名，不写库", async () => {
    const token = await registerDevice("10.0.2.2");
    const error = (await call(devicesRouter.heartbeat, heartbeatInput("2.0.2"), {
      context: heartbeatContext(token, null),
    }).catch((e: unknown) => e)) as ORPCError<string, { field?: string }>;

    expect(error.code).toBe("EC-54");
    expect(error.data?.field).toBe("X-Client-Timestamp");
    expect(state.heartbeatWrites).toBe(0);
  });

  it("同分钟同体二次请求 → 只写一次库（分钟自然幂等）", async () => {
    const token = await registerDevice("10.0.2.3");
    const input = heartbeatInput("2.0.3");

    const first = await call(devicesRouter.heartbeat, input, { context: heartbeatContext(token, 5) });
    const second = await call(devicesRouter.heartbeat, input, {
      context: heartbeatContext(token, 5),
    });

    expect(second.serverTime).toBe(first.serverTime);
    expect(state.heartbeatWrites).toBe(1);
  });

  it("设备 suspended → 403 EC-29（不回 200）", async () => {
    const token = await registerDevice("10.0.2.4");
    const device = [...state.devices.values()][0];
    if (device) device.status = "suspended";

    const error = (await call(devicesRouter.heartbeat, heartbeatInput("2.0.4"), {
      context: heartbeatContext(token, 5),
    }).catch((e: unknown) => e)) as ORPCError;

    expect(error.code).toBe("EC-29");
    expect(state.heartbeatWrites).toBe(0);
  });

  it("第 13 次心跳 → 429 RATE_LIMITED（data.code=HEARTBEAT_RATE_LIMITED）", async () => {
    const token = await registerDevice("10.0.2.5");
    for (let i = 0; i < HEARTBEAT_RATE_LIMIT; i += 1) {
      await call(devicesRouter.heartbeat, heartbeatInput(`2.0.5-${i}`), {
        context: heartbeatContext(token, 5),
      });
    }

    const error = (await call(devicesRouter.heartbeat, heartbeatInput("2.0.5-over"), {
      context: heartbeatContext(token, 5),
    }).catch((e: unknown) => e)) as ORPCError<string, { code?: string }>;

    expect(error.code).toBe("RATE_LIMITED");
    expect(error.data?.code).toBe(HEARTBEAT_RATE_LIMITED_CODE);
  });
});
