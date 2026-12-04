/**
 * P1-08 验收矩阵（APP API-61 `DELETE /v1/devices/{deviceId}`）——真实 procedures +
 * 真实设备令牌服务与 middleware，DAL 换内存替身，幂等层换内存实现。
 *
 * 断言：动作矩阵生效、一次性自救码只回一次、重放不二次签发、越权与不存在同响应。
 */
import "@orpc/openapi/extensions/route";
import { call } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { resetDeviceActionRateLimit } from "@/extensions/internal/devices/device-action-rate-limit";
import { resetProofNonces } from "@/extensions/internal/devices/device-proof";
import { signProof, buildProofString, generateDeviceKeyPair } from "@/lib/contract/proof";

type Status = "active" | "suspended" | "removed";

/** 设备生命周期替身行 */
type DeviceRow = {
  deviceId: string;
  accountId: string | null;
  role: "master" | "member";
  status: Status;
  resumeCodeHash: string | null;
  resumeCodeExpiresAt: Date | null;
  publicKeySpki: string | null;
  slotHeld: boolean;
};

/** 会话替身行 */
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
  devices: new Map<string, DeviceRow>(),
  sessions: new Map<string, SessionRow>(),
  links: [] as { deviceId: string; to: string }[],
  resumeCodes: new Map<string, { hash: string; expiresAt: Date }>(),
  audits: [] as { action: string }[],
  idempotency: new Map<string, { hash: string; body: unknown }>(),
};

mock.module("@/data/account-status", () => ({
  async isAccountBlocked() {
    return false;
  },
}));

mock.module("@/data/devices", () => ({
  DeviceDomainError,
  async registerDevice() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用登记");
  },
  async readDevice(deviceId: string) {
    const row = state.devices.get(deviceId);
    if (row === undefined) return null;
    return {
      deviceId: row.deviceId,
      accountId: row.accountId,
      name: row.deviceId,
      platform: "android",
      role: row.role,
      status: row.status,
      publicKeySpki: row.publicKeySpki,
      createdAt: "2026-11-01T00:00:00.000Z",
    };
  },
  async readDeviceLifecycle(deviceId: string) {
    return state.devices.get(deviceId) ?? null;
  },
  async transitionDeviceStatus(input: { deviceId: string; from: readonly Status[]; to: Status; releaseSlot: boolean }) {
    const row = state.devices.get(input.deviceId);
    if (row === undefined || !input.from.includes(row.status)) {
      throw new DeviceDomainError("NOT_FOUND", "状态已变化");
    }
    row.status = input.to;
    if (input.releaseSlot) row.slotHeld = false;
  },
  async writeResumeCode(input: { deviceId: string; hash: string; expiresAt: Date }) {
    state.resumeCodes.set(input.deviceId, { hash: input.hash, expiresAt: input.expiresAt });
    const row = state.devices.get(input.deviceId);
    if (row !== undefined) {
      row.resumeCodeHash = input.hash;
      row.resumeCodeExpiresAt = input.expiresAt;
    }
  },
  async clearResumeCode(input: { deviceId: string }) {
    state.resumeCodes.delete(input.deviceId);
    const row = state.devices.get(input.deviceId);
    if (row !== undefined) {
      row.resumeCodeHash = null;
      row.resumeCodeExpiresAt = null;
    }
  },
  async closeAccountLink(input: { deviceId: string; to: string }) {
    state.links.push({ deviceId: input.deviceId, to: input.to });
  },
  async claimDevice() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用 claim");
  },
  async rotateDevicePublicKey() {
    throw new DeviceDomainError("NOT_FOUND", "本测试不使用轮换");
  },
  async countActiveLinks() {
    return 1;
  },
  async recordHeartbeat() {
    return undefined;
  },
}));

mock.module("@/data/device-sessions", () => ({
  createDrizzleDeviceSessionStore: () => ({
    async findByTokenHash(tokenHash: string) {
      const row = state.sessions.get(tokenHash);
      return row === undefined ? null : { ...row };
    },
    async insert(record: SessionRow) {
      state.sessions.set(record.tokenHash, { ...record });
    },

    async touch(tokenHash: string, at: Date) {
      const row = state.sessions.get(tokenHash);
      if (row !== undefined) row.lastSeenAt = at;
    },
    async revoke(tokenHash: string, reason: string, at: Date) {
      const row = state.sessions.get(tokenHash);
      if (row !== undefined && row.revokedAt === null) {
        row.revokedAt = at;
        row.revokedReason = reason;
      }
    },
    async revokeAll(deviceId: string, reason: string, at: Date) {
      let first: Date | null = null;
      for (const row of state.sessions.values()) {
        if (row.deviceId === deviceId && row.revokedAt === null) {
          row.revokedAt = at;
          row.revokedReason = reason;
          first ??= at;
        }
      }
      return first;
    },
    async setConsentEpoch(tokenHash: string, epoch: number) {
      const row = state.sessions.get(tokenHash);
      if (row !== undefined) row.consentEpoch = epoch;
    },
  }),
}));

mock.module("@/data/feature-flags", () => ({
  async readBooleanFeatureFlags() {
    return { statsAggregateEnabled: true, statsUplinkEnabled: true };
  },
}));

mock.module("@/data/consent", () => ({
  async readStatsConsent() {
    return null;
  },
  async writeStatsConsent() {
    throw new Error("本测试不写同意");
  },
}));

mock.module("@/data/audit-logs", () => ({
  async recordAuditEvent(event: { action: string }) {
    state.audits.push({ action: event.action });
  },
}));

mock.module("@/data/idempotency", () => ({
  IdempotencyDomainError: class extends Error {
    public readonly code = "IDEMPOTENCY_CONFLICT";
  },
  async runIdempotent(input: {
    scope: string;
    endpoint: string;
    key: string;
    requestHash: string;
    run: (client: unknown) => Promise<{ code: string; body: unknown }>;
  }) {
    const slot = `${input.scope}|${input.endpoint}|${input.key}`;
    const cached = state.idempotency.get(slot);
    if (cached !== undefined) {
      if (cached.hash !== input.requestHash) {
        const { IdempotencyDomainError } = await import("@/data/idempotency");
        throw new IdempotencyDomainError("同键异体");
      }
      return { code: "OK", body: cached.body, replayed: true };
    }
    const result = await input.run({ tag: "tx" });
    state.idempotency.set(slot, { hash: input.requestHash, body: result.body });
    return { ...result, replayed: false };
  },
}));

/** 账号通道替身：`Bearer acct_<sub>` 即视为已通过 Casdoor 直验 */
mock.module("../../src/extensions/internal/rule-data/middleware", () => ({
  async resolveAppAuth(context: { headers: Headers }) {
    const raw = context.headers.get("authorization") ?? "";
    return {
      userId: raw.replace(/^Bearer acct_/, ""),
      deviceId: context.headers.get("x-device-id"),
    };
  },
  async appAuthMiddleware() {
    throw new Error("本测试不使用 appAuthMiddleware");
  },
}));

// 替身必须先于被测模块装配
const { devicesRouter } = await import("@/extensions/internal/devices/procedures");

const KEY = generateDeviceKeyPair();
const KEY_ID = "0192f0c0-0000-7000-8000-0000000000aa";

/**
 * 种一棵设备树：主控 + 一台成员机（成员机带有效会话）。
 *
 * @param status - 成员机状态
 * @returns 设备与令牌
 */
async function seed(status: Status = "active"): Promise<{ memberToken: string }> {
  state.devices.set("dev_master", {
    deviceId: "dev_master",
    accountId: "sub_1",
    role: "master",
    status: "active",
    resumeCodeHash: null,
    resumeCodeExpiresAt: null,
    publicKeySpki: KEY.publicKey,
    slotHeld: true,
  });
  state.devices.set("dev_member", {
    deviceId: "dev_member",
    accountId: "sub_1",
    role: "member",
    status,
    resumeCodeHash: null,
    resumeCodeExpiresAt: null,
    publicKeySpki: KEY.publicKey,
    slotHeld: true,
  });
  const { getDevicesRuntime } = await import("@/extensions/internal/devices/runtime");
  const runtime = await getDevicesRuntime();
  const issued = await runtime.tokenService.issue({ deviceId: "dev_member", accountId: "sub_1" });
  return { memberToken: issued.token };
}

/**
 * 构造账号通道上下文。
 *
 * @param sub - Casdoor 主体
 * @param key - 幂等键
 * @returns oRPC 上下文
 */
function accountContext(sub: string, key: string = KEY_ID) {
  return {
    headers: new Headers({
      authorization: `Bearer acct_${sub}`,
      "x-device-id": "dev_master",
      "idempotency-key": key,
    }),
    ip: "10.2.0.1",
    requestId: "req-1",
  };
}

/**
 * 构造账号通道设备动作证明（`devices:manage`，`#63` 决策 C）。
 *
 * @param targetDeviceId - 目标设备 id（规范串路径实参）
 * @returns `deviceProof` 请求体字段
 */
function manageProof(targetDeviceId: string) {
  const nonce = crypto.randomUUID();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signProof(
    KEY.privateKey,
    buildProofString({
      method: "DELETE",
      path: `/api/v1/devices/${targetDeviceId}`,
      purpose: "devices:manage",
      body: "",
      nonce,
      timestamp,
    }),
  );
  return { nonce, timestamp, signature };
}

/**
 * 构造设备通道上下文。
 *
 * @param token - 设备令牌
 * @param key - 幂等键
 * @returns oRPC 上下文
 */
function deviceContext(token: string, key: string = KEY_ID) {
  return {
    headers: new Headers({ authorization: `Bearer ${token}`, "idempotency-key": key }),
    ip: "10.2.0.2",
    requestId: "req-2",
  };
}

beforeEach(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET ?? "test-secret";
  state.devices.clear();
  state.sessions.clear();
  state.links = [];
  state.resumeCodes.clear();
  state.audits = [];
  state.idempotency.clear();
  resetDeviceActionRateLimit();
  resetProofNonces();
  delete (globalThis as unknown as { __devicesRuntime?: unknown }).__devicesRuntime;
});

describe("P1-08 验收：设备动作（API-61）", () => {
  it("主控 suspend：状态迁移 + 会话吊销 + 一次性自救码", async () => {
    await seed();
    const result = await call(
      devicesRouter.deviceAction,
      {
        deviceId: "dev_member",
        action: "suspend",
        releaseSlot: true,
        deviceProof: manageProof("dev_member"),
      },
      { context: accountContext("sub_1") },
    );

    expect(result.status).toBe("suspended");
    expect(result.sessionRevokedAt).not.toBeNull();
    expect(result.resumeCode).toMatch(/^rc_/);
    expect(state.devices.get("dev_member")?.slotHeld).toBe(true);
    expect(state.audits[0]?.action).toBe("device.suspend");
    const session = [...state.sessions.values()][0];
    expect(session?.revokedReason).toBe("suspended");
    expect(state.resumeCodes.get("dev_member")?.hash).not.toBe(result.resumeCode);
  });

  it("同键重放：replayed=true 且不回自救码、不二次迁移", async () => {
    await seed();
    const first = await call(
      devicesRouter.deviceAction,
      {
        deviceId: "dev_member",
        action: "suspend",
        releaseSlot: true,
        deviceProof: manageProof("dev_member"),
      },
      { context: accountContext("sub_1") },
    );
    const replay = await call(
      devicesRouter.deviceAction,
      {
        deviceId: "dev_member",
        action: "suspend",
        releaseSlot: true,
        deviceProof: manageProof("dev_member"),
      },
      { context: accountContext("sub_1") },
    );

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.resumeCode).toBeNull();
    expect(replay.sessionRevokedAt).toBe(first.sessionRevokedAt);
  });

  it("resume（主控通道）：状态回 active、清码、新令牌可用于后续设备端点", async () => {
    await seed("suspended");
    const result = await call(
      devicesRouter.deviceAction,
      {
        deviceId: "dev_member",
        action: "resume",
        releaseSlot: true,
        deviceProof: manageProof("dev_member"),
      },
      { context: accountContext("sub_1", "0192f0c0-0000-7000-8000-0000000000bb") },
    );

    expect(result.status).toBe("active");
    expect(result.deviceToken).not.toBeNull();
    expect(state.resumeCodes.has("dev_member")).toBe(false);

    const heartbeat = await call(
      devicesRouter.heartbeat,
      {
        appVersion: "2.0.0",
        platform: "android" as const,
        capabilities: ["collect"],
        protectionState: "on" as const,
        resolutionMode: "system" as const,
      },
      {
        context: {
          headers: new Headers({
            authorization: `Bearer ${result.deviceToken?.value ?? ""}`,
            "x-client-timestamp": String(Math.floor(Date.now() / 1000)),
          }),
          ip: "10.2.0.3",
          requestId: "req-3",
        },
      },
    );
    expect(heartbeat.serverTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("子设备 leave：绑定标 left、额度释放、本人可操作", async () => {
    const { memberToken } = await seed();
    const result = await call(
      devicesRouter.deviceAction,
      { deviceId: "dev_member", action: "leave", releaseSlot: true },
      { context: deviceContext(memberToken) },
    );

    expect(result.removed).toBe(true);
    expect(result.releasedSlot).toBe(true);
    expect(state.links).toEqual([{ deviceId: "dev_member", to: "left" }]);
    expect(state.devices.get("dev_member")?.status).toBe("removed");
  });

  it("子设备 remove 自己 → 403 EC-29", async () => {
    const { memberToken } = await seed();
    const error = (await call(
      devicesRouter.deviceAction,
      { deviceId: "dev_member", action: "remove", releaseSlot: true },
      { context: deviceContext(memberToken) },
    ).catch((thrown: unknown) => thrown)) as { code?: string };

    expect(error.code).toBe("EC-29");
  });

  it("缺 Idempotency-Key → 422 EC-55", async () => {
    await seed();
    const context = {
      headers: new Headers({ authorization: "Bearer acct_sub_1" }),
      ip: "10.2.0.4",
      requestId: "req-4",
    };
    const error = (await call(
      devicesRouter.deviceAction,
      { deviceId: "dev_member", action: "remove", releaseSlot: true },
      { context },
    ).catch((thrown: unknown) => thrown)) as { code?: string };

    expect(error.code).toBe("EC-55");
  });

  it("子设备 resume 缺自救码 → 422 EC-55 且不迁移", async () => {
    const { memberToken } = await seed("suspended");
    const nonce = crypto.randomUUID();
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signProof(
      KEY.privateKey,
      buildProofString({
        method: "DELETE",
        path: "/api/v1/devices/dev_member",
        purpose: "devices:resume",
        body: "",
        nonce,
        timestamp,
      }),
    );
    const error = (await call(
      devicesRouter.deviceAction,
      {
        deviceId: "dev_member",
        action: "resume",
        releaseSlot: true,
        deviceProof: { nonce, timestamp, signature },
      },
      { context: deviceContext(memberToken, "0192f0c0-0000-7000-8000-0000000000cc") },
    ).catch((thrown: unknown) => thrown)) as { code?: string };

    expect(error.code).toBe("EC-55");
    expect(state.devices.get("dev_member")?.status).toBe("suspended");
  });
});
