/**
 * P1-10 验收矩阵（`tasks/plan.md` API-75 写同意）——真实 procedures + 真实设备令牌
 * 服务与 middleware，只把 DAL 换成内存替身。
 *
 * 断言：纪元首写为 1、同值不推进、切换 +1、令牌纪元落后 403 `EC-67`、
 * proof 重放 409 `EC-98`。
 */
import "@orpc/openapi/extensions/route";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { resetConsentRateLimit } from "@/extensions/internal/devices/consent-rate-limit";
import { resetProofNonces } from "@/extensions/internal/devices/device-proof";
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

type ConsentRow = {
  consentId: string;
  deviceId: string;
  accountId: string | null;
  state: "granted" | "revoked";
  consentEpoch: number;
  consentedAt: Date;
  revokedAt: Date | null;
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
  consents: new Map<string, ConsentRow>(),
  writes: [] as ConsentRow[],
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

mock.module("@/data/consent", () => ({
  async readStatsConsent(deviceId: string) {
    return state.consents.get(deviceId) ?? null;
  },
  async writeStatsConsent(input: {
    deviceId: string;
    accountId: string | null;
    state: "granted" | "revoked";
    now: Date;
  }) {
    const current = state.consents.get(input.deviceId);
    const record: ConsentRow =
      current === undefined
        ? {
            consentId: `con_${input.deviceId}`,
            deviceId: input.deviceId,
            accountId: input.accountId,
            state: input.state,
            consentEpoch: 1,
            consentedAt: input.now,
            revokedAt: input.state === "revoked" ? input.now : null,
          }
        : current.state === input.state
          ? current
          : {
              ...current,
              state: input.state,
              consentEpoch: current.consentEpoch + 1,
              consentedAt: input.state === "granted" ? input.now : current.consentedAt,
              revokedAt: input.state === "revoked" ? input.now : null,
            };
    if (current === undefined || current.state !== input.state) {
      state.consents.set(input.deviceId, record);
      state.writes.push(record);
      return { record, changed: true };
    }
    return { record, changed: false };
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
    async setConsentEpoch(tokenHash: string, epoch: number) {
      const row = state.sessions.get(tokenHash);
      if (row) row.consentEpoch = epoch;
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
const CONSENT_PATH = "/api/v1/stats/consent";

/** 与 procedure 同构的稳定序列化（键按字典序） */
function consentBody(granted: boolean, policyVersion = "rev_1", consentVersion = "cv_1") {
  return JSON.stringify({ consentVersion, granted, policyVersion });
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
      body: JSON.stringify({
        platform: "android",
        appVersion: null,
        deviceName: null,
        publicKey: KEY.publicKey,
      }),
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

/** 构造一次写同意调用（可选复用 nonce 制造重放） */
function consentCall(token: string, options: { granted?: boolean; nonce?: string; policyVersion?: string } = {}) {
  const granted = options.granted ?? true;
  const policyVersion = options.policyVersion ?? "rev_1";
  const nonce = options.nonce ?? crypto.randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signProof(
    KEY.privateKey,
    buildProofString({
      method: "PUT",
      path: CONSENT_PATH,
      purpose: "stats:consent",
      body: consentBody(granted, policyVersion),
      nonce,
      timestamp,
    }),
  );
  const input = {
    granted,
    policyVersion,
    consentVersion: "cv_1",
    deviceProof: { nonce, timestamp, signature },
  };
  const context = {
    headers: new Headers({ authorization: `Bearer ${token}` }),
    ip: "10.0.0.1",
    requestId: "req-1",
  };
  return { input, context };
}

beforeEach(() => {
  state.devices.clear();
  state.sessions.clear();
  state.consents.clear();
  state.writes = [];
  state.deviceSeq = 0;
  resetConsentRateLimit();
  resetProofNonces();
  delete (globalThis as unknown as { __devicesRuntime?: unknown }).__devicesRuntime;
});

describe("P1-10 验收：写同意（API-75）", () => {
  it("首次授予：纪元 1，并把纪元同步回令牌会话", async () => {
    const token = await registerDevice("10.1.0.1");
    const { input, context } = consentCall(token);
    const result = await call(devicesRouter.consent, input, { context });

    expect(result).toMatchObject({ state: "granted", consentEpoch: 1, revokedAt: null });
    expect(result.consentId.startsWith("con_")).toBe(true);
    const session = [...state.sessions.values()][0];
    expect(session?.consentEpoch).toBe(1);
  });

  it("同值重复：200 且纪元不变、只落库一次", async () => {
    const token = await registerDevice("10.1.0.2");
    const first = consentCall(token);
    await call(devicesRouter.consent, first.input, { context: first.context });
    const second = consentCall(token);
    const again = await call(devicesRouter.consent, second.input, { context: second.context });
    expect(again.consentEpoch).toBe(1);
    expect(state.writes).toHaveLength(1);
  });

  it("授予 → 撤回：纪元 +1 且回 revokedAt", async () => {
    const token = await registerDevice("10.1.0.3");
    const first = consentCall(token);
    await call(devicesRouter.consent, first.input, { context: first.context });
    const revoke = consentCall(token, { granted: false });
    const result = await call(devicesRouter.consent, revoke.input, { context: revoke.context });

    expect(result).toMatchObject({ state: "revoked", consentEpoch: 2 });
    expect(result.revokedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("令牌纪元落后于台账 → 403 EC-67，且不落库", async () => {
    const token = await registerDevice("10.1.0.4");
    const deviceId = [...state.devices.keys()][0]!;
    state.consents.set(deviceId, {
      consentId: "con_seed",
      deviceId,
      accountId: null,
      state: "granted",
      consentEpoch: 5,
      consentedAt: new Date("2026-11-20T00:00:00.000Z"),
      revokedAt: null,
    });
    const { input, context } = consentCall(token, { granted: false });
    const error = (await call(devicesRouter.consent, input, { context }).catch((e: unknown) => e)) as
      | ORPCError<string, { reason?: string }>
      | undefined;

    expect(error?.code).toBe("EC-67");
    expect(error?.data?.reason).toBe("epoch_stale");
    expect(state.writes).toHaveLength(0);
  });

  it("proof 重放 → 409 EC-98", async () => {
    const token = await registerDevice("10.1.0.5");
    const nonce = crypto.randomUUID();
    const first = consentCall(token, { nonce });
    await call(devicesRouter.consent, first.input, { context: first.context });
    const replay = consentCall(token, { nonce });
    const error = (await call(devicesRouter.consent, replay.input, {
      context: replay.context,
    }).catch((e: unknown) => e)) as ORPCError | undefined;
    expect(error?.code).toBe("EC-98");
  });
});
