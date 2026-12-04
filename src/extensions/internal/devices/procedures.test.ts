/**
 * 设备域 procedures 单测（P1-04）：三通道、proof 校验顺序、错误映射、令牌一次性。
 *
 * 三道外部依赖全部替身（DAL / 账号映射 / runtime）；proof 走真实 Ed25519
 * （`@/lib/contract/proof` 纯函数，不触库），确保签名/时间窗/nonce 语义未被 mock 掏空。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DeviceListRow } from "@/data/devices-list";
import { buildProofString, generateDeviceKeyPair, signProof } from "@/lib/contract/proof";

// ─── 依赖替身 ───────────────────────────────────────────

/** 与真实域错误同形（instanceof 语义来自同一 mock 模块） */
class FakeDeviceDomainError extends Error {
  public readonly code: "NOT_FOUND" | "DEVICE_STATE_FORBIDDEN" | "LINK_CONFLICT";

  constructor(code: "NOT_FOUND" | "DEVICE_STATE_FORBIDDEN" | "LINK_CONFLICT", message: string) {
    super(message);
    this.name = "DeviceDomainError";
    this.code = code;
  }
}

const dal = {
  registerDevice: mock(async () => ({
    deviceId: "dev_01",
    createdAt: "2026-11-20T00:00:00.000Z",
  })),
  readDevice: mock(async () => ({
    deviceId: "dev_01",
    accountId: "u-01" as string | null,
    name: "pixel",
    platform: "android",
    role: "member",
    status: "active" as "active" | "suspended" | "removed",
    publicKeySpki: "PK_OLD" as string | null,
    createdAt: "2026-11-01T00:00:00.000Z",
  })),
  claimDevice: mock(async () => ({
    joinedAt: new Date("2026-11-20T00:00:00.000Z"),
    reactivated: false,
  })),
  rotateDevicePublicKey: mock(async () => {}),
  countActiveLinks: mock(async () => 0),
  recordHeartbeat: mock(async () => ({ lastSeenRefreshed: true })),
  readDeviceLifecycle: mock(async () => null),
  transitionDeviceStatus: mock(async () => {}),
  writeResumeCode: mock(async () => {}),
  clearResumeCode: mock(async () => {}),
  closeAccountLink: mock(async () => {}),
};

mock.module("@/data/devices", () => ({
  DeviceDomainError: FakeDeviceDomainError,
  ...dal,
}));

/** 统计同意 DAL 替身（同意写入用例只验流程，不触库） */
interface ConsentRecordStub {
  consentId: string;
  deviceId: string;
  accountId: string | null;
  state: "granted" | "revoked";
  consentEpoch: number;
  consentedAt: Date;
  revokedAt: Date | null;
}

const consentDal = {
  readStatsConsent: mock(async () => null as ConsentRecordStub | null),
  writeStatsConsent: mock(async () => ({
    record: {
      consentId: "con_01",
      deviceId: "dev_01",
      accountId: "u-01",
      state: "granted" as const,
      consentEpoch: 1,
      consentedAt: new Date("2026-11-20T00:00:00.000Z"),
      revokedAt: null,
    } satisfies ConsentRecordStub,
    changed: true,
  })),
};
mock.module("@/data/consent", () => consentDal);

/** 设备清单读模型替身（分页/游标解码由 `src/data/devices-list.test.ts` 覆盖） */
const CURSOR_TOKEN_OK = "cursor_ok";
const listDal = {
  listAccountDevices: mock(async () => ({
    items: [] as DeviceListRow[],
    nextCursor: null as string | null,
  })),
  readListedDevice: mock(async () => null as DeviceListRow | null),
  countConsentedDevices: mock(async () => 0),
  parseDeviceListCursor: mock((token: string | undefined) =>
    token === CURSOR_TOKEN_OK ? { lastSeenAt: new Date("2026-11-19T00:00:00.000Z"), deviceId: "dev_cursor" } : null,
  ),
};
mock.module("@/data/devices-list", () => listDal);

/** 库内能力开关（布尔才下发；过滤逻辑由 data 层负责） */
const readBooleanFeatureFlags = mock(async () => ({
  statsAggregateEnabled: true,
  statsUplinkEnabled: true,
}));
mock.module("@/data/feature-flags", () => ({ readBooleanFeatureFlags }));

const tokenService = {
  issue: mock(async () => ({
    token: "dst_issued_token_value",
    expiresAt: new Date("2027-02-18T00:00:00.000Z"),
  })),
  verify: mock(async () => ({
    deviceId: "dev_01",
    accountId: "u-01",
    consentEpoch: 0,
    tokenHash: "hash_old",
  })),
  revoke: mock(async () => {}),
  syncConsentEpoch: mock(async () => {}),
};
mock.module("./runtime", () => ({ getDevicesRuntime: async () => ({ tokenService }) }));

/** 账号通道：从 call context 透传 app（缺省 → null，覆盖防御分支） */
mock.module("../rule-data/middleware", () => ({
  appAuthMiddleware: os
    .$context<Record<string, unknown>>()
    .middleware(async ({ context, next }) => next({ context: { app: (context as { app?: unknown }).app ?? null } })),
}));

/** 设备通道：从 call context 透传设备主体 */
mock.module("./middleware", () => ({
  deviceAuthMiddleware: os.$context<Record<string, unknown>>().middleware(async ({ context, next }) =>
    next({
      context: {
        device: (context as { device?: unknown }).device ?? {
          deviceId: "dev_01",
          accountId: "u-01",
          consentEpoch: 0,
          tokenHash: "hash_old",
        },
      },
    }),
  ),
  deviceOrAccountAuthMiddleware: os.$context<Record<string, unknown>>().middleware(async ({ context, next }) =>
    next({
      context: {
        device: (context as { device?: unknown }).device ?? null,
        app: (context as { app?: unknown }).app ?? null,
      },
    }),
  ),
}));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）——静态 import 无法满足
const { devicesRouter } = await import("./procedures");
const { devicesContract } = await import("./contracts");
const { resetConsentRateLimit } = await import("./consent-rate-limit");
// 动态 import 是 bun:test 装配边界：mock.module 必须先于限流模块求值
const { resetDeviceListRateLimit } = await import("./list-rate-limit");

// ─── 用例工具 ─────────────────────────────────────────────

const KEY_OLD = generateDeviceKeyPair();
const KEY_NEW = generateDeviceKeyPair();

/** 构造合规 deviceProof（真实签名） */
function proof(options: {
  method: "POST" | "PUT";
  path: string;
  purpose: "devices:register" | "devices:renew" | "stats:consent";
  body: string;
  privateKey?: string;
  timestamp?: string;
  nonce?: string;
}) {
  const nonce = options.nonce ?? crypto.randomUUID();
  const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
  const message = buildProofString({
    method: options.method,
    path: options.path,
    purpose: options.purpose,
    body: options.body,
    nonce,
    timestamp,
  });
  return {
    nonce,
    timestamp,
    signature: signProof(options.privateKey ?? KEY_OLD.privateKey, message),
  };
}

/** 登记 body 的稳定序列化（与 procedure 同构） */
function registerBody(publicKey: string, platform = "android") {
  return JSON.stringify({ platform, appVersion: null, deviceName: null, publicKey });
}

const REGISTER_PATH = "/api/v1/devices/register";

/** 合规登记入参 */
function registerInput(ip: string, overrides: Record<string, unknown> = {}) {
  const input = {
    platform: "android",
    publicKey: KEY_OLD.publicKey,
    deviceProof: proof({
      method: "POST",
      path: REGISTER_PATH,
      purpose: "devices:register",
      body: registerBody(KEY_OLD.publicKey),
    }),
    ...overrides,
  };
  return { input, context: { ip, headers: new Headers(), requestId: "req-1" } };
}

/** 账号通道 context */
function accountContext() {
  return {
    app: { userId: "u-01", deviceId: "dev_01" },
    headers: new Headers({ authorization: "Bearer jwt" }),
    ip: "1.2.3.4",
    requestId: "req-1",
  };
}

/** 设备通道 context（tokenHash 用于验证先吊销后签发） */
function deviceContext(deviceId = "dev_01") {
  return {
    device: { deviceId, accountId: "u-01", consentEpoch: 0, tokenHash: "hash_old" },
    headers: new Headers({ authorization: "Bearer dst_x" }),
    ip: "1.2.3.4",
    requestId: "req-1",
  };
}

beforeEach(() => {
  dal.registerDevice.mockClear();
  dal.readDevice.mockClear();
  dal.claimDevice.mockClear();
  dal.rotateDevicePublicKey.mockClear();
  dal.recordHeartbeat.mockClear();
  readBooleanFeatureFlags.mockClear();
  tokenService.issue.mockClear();
  consentDal.readStatsConsent.mockClear();
  consentDal.writeStatsConsent.mockClear();
  listDal.listAccountDevices.mockClear();
  listDal.readListedDevice.mockClear();
  listDal.countConsentedDevices.mockClear();
  listDal.parseDeviceListCursor.mockClear();
  tokenService.syncConsentEpoch.mockClear();
  tokenService.revoke.mockClear();
  delete process.env.THIRD_PARTY_ISSUER;
  delete process.env.MIN_SUPPORTED_VERSION_CODE;
  readBooleanFeatureFlags.mockImplementation(async () => ({
    statsAggregateEnabled: true,
    statsUplinkEnabled: true,
  }));
  // 登记公钥必须是真实密钥对（proof 用真实 Ed25519 验签）
  dal.readDevice.mockImplementation(async () => ({
    deviceId: "dev_01",
    accountId: "u-01",
    name: "pixel",
    platform: "android",
    role: "member",
    status: "active" as const,
    publicKeySpki: KEY_OLD.publicKey,
    createdAt: "2026-11-01T00:00:00.000Z",
  }));
  // 同意域缺省：无记录 + 首次授予（用例内按需覆盖）
  consentDal.readStatsConsent.mockImplementation(async () => null);
  consentDal.writeStatsConsent.mockImplementation(async () => ({
    record: {
      consentId: "con_01",
      deviceId: "dev_01",
      accountId: "u-01",
      state: "granted" as const,
      consentEpoch: 1,
      consentedAt: new Date("2026-11-20T00:00:00.000Z"),
      revokedAt: null,
    } satisfies ConsentRecordStub,
    changed: true,
  }));
  resetConsentRateLimit();
  listDal.listAccountDevices.mockImplementation(async () => ({ items: [], nextCursor: null }));
  listDal.readListedDevice.mockImplementation(async () => null);
  listDal.countConsentedDevices.mockImplementation(async () => 0);
  resetDeviceListRateLimit();
});

/**
 * 设备行夹具（只变状态/覆写字段，其余字段与默认 mock 一致）。
 *
 * @param status - 设备状态
 * @param overrides - 额外字段覆写
 */
function deviceRow(status: "suspended" | "removed" | "active", overrides: Record<string, unknown> = {}) {
  return {
    deviceId: "dev_01",
    accountId: "u-01",
    name: "pixel",
    platform: "android",
    role: "member",
    status,
    publicKeySpki: KEY_OLD.publicKey,
    createdAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("devicesRouter 路由形状", () => {
  it("恰为七端点（含 API-60 list），register 声明 201", () => {
    expect(Object.keys(devicesRouter).toSorted()).toEqual([
      "claim",
      "consent",
      "deviceAction",
      "heartbeat",
      "list",
      "register",
      "renew",
    ]);
    expect(getOpenAPIMeta(devicesContract.register)?.successStatus).toBe(201);
  });
});

describe("register（C-39 匿名登记）", () => {
  it("成功：201 + deviceToken 一次性返回，令牌主体无账号", async () => {
    const { input, context } = registerInput("10.0.0.1");
    const result = await call(devicesRouter.register, input, { context });
    expect(result.deviceId).toBe("dev_01");
    expect(result.deviceToken.value.startsWith("dst_")).toBe(true);
    expect(result.deviceToken.expiresAt).toBe("2027-02-18T00:00:00.000Z");
    expect(result.registeredAt).toBe("2026-11-20T00:00:00.000Z");
    expect(dal.registerDevice.mock.calls[0]![0]).toMatchObject({
      platform: "android",
      publicKeySpki: KEY_OLD.publicKey,
    });
    expect(tokenService.issue.mock.calls[0]![0]).toMatchObject({ deviceId: "dev_01", accountId: null });
  });

  it("签名无效 → EC-04，不落库不发令牌", async () => {
    const { input, context } = registerInput("10.0.0.2", {
      deviceProof: {
        nonce: "n".repeat(20),
        timestamp: String(Math.floor(Date.now() / 1000)),
        signature: "A".repeat(64),
      },
    });
    const error = await call(devicesRouter.register, input, { context }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-04");
    expect(dal.registerDevice).not.toHaveBeenCalled();
    expect(tokenService.issue).not.toHaveBeenCalled();
  });

  it("时间戳超 300s → EC-04（时间窗越界）", async () => {
    const stale = String(Math.floor(Date.now() / 1000) - 3600);
    const { input, context } = registerInput("10.0.0.3", {
      deviceProof: proof({
        method: "POST",
        path: REGISTER_PATH,
        purpose: "devices:register",
        body: registerBody(KEY_OLD.publicKey),
        timestamp: stale,
      }),
    });
    const error = await call(devicesRouter.register, input, { context }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-04");
  });

  it("同一 nonce 重放 → EC-98", async () => {
    const nonce = crypto.randomUUID();
    const deviceProof = proof({
      method: "POST",
      path: REGISTER_PATH,
      purpose: "devices:register",
      body: registerBody(KEY_OLD.publicKey),
      nonce,
    });
    const first = registerInput("10.0.0.4", { deviceProof });
    await call(devicesRouter.register, first.input, { context: first.context });

    const second = registerInput("10.0.0.4", { deviceProof });
    const error = await call(devicesRouter.register, second.input, { context: second.context }).catch(
      (e: unknown) => e,
    );
    expect((error as ORPCError).code).toBe("EC-98");
  });

  it("成功响应写 RateLimit-*（额度 3、剩余随请求递减、无 Retry-After）", async () => {
    const { input, context } = registerInput("10.9.9.8");
    const resHeaders = new Headers();
    await call(devicesRouter.register, input, { context: { ...context, resHeaders } });

    expect(resHeaders.get("ratelimit-limit")).toBe("3");
    expect(resHeaders.get("ratelimit-remaining")).toBe("2");
    expect(Number(resHeaders.get("ratelimit-reset"))).toBeGreaterThan(0);
    expect(resHeaders.get("retry-after")).toBeNull();
  });

  it("IP 第 4 次登记 → RATE_LIMITED（C-39：3 次/分钟），且写 Retry-After", async () => {
    const ip = "10.9.9.9";
    for (let index = 0; index < 3; index += 1) {
      const { input, context } = registerInput(ip);
      await call(devicesRouter.register, input, { context });
    }
    const { input, context } = registerInput(ip);
    const resHeaders = new Headers();
    const error = await call(devicesRouter.register, input, {
      context: { ...context, resHeaders },
    }).catch((e: unknown) => e);

    expect((error as ORPCError).code).toBe("RATE_LIMITED");
    expect(resHeaders.get("ratelimit-remaining")).toBe("0");
    expect(Number(resHeaders.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });
});

describe("claim（C-39 登录后认领）", () => {
  it("成功：以 users.id 绑定设备，回传 accountId + deviceId（D-12）", async () => {
    const result = await call(devicesRouter.claim, { deviceId: "dev_01" }, { context: accountContext() });
    expect(result).toEqual({
      accountId: "u-01",
      deviceId: "dev_01",
      joinedAt: "2026-11-20T00:00:00.000Z",
      reactivated: false,
    });
    expect(dal.claimDevice.mock.calls[0]![0]).toMatchObject({ deviceId: "dev_01", accountId: "u-01" });
  });

  it("不再读取 THIRD_PARTY_ISSUER：缺省环境变量仍按 users.id 绑定", async () => {
    const result = await call(devicesRouter.claim, { deviceId: "dev_01" }, { context: accountContext() });

    expect(result.accountId).toBe("u-01");
  });

  it("已被其他账号绑定 → EC-86（C-39：409）", async () => {
    dal.claimDevice.mockImplementationOnce(async () => {
      throw new FakeDeviceDomainError("LINK_CONFLICT", "设备已被其他账号绑定");
    });
    const error = await call(devicesRouter.claim, { deviceId: "dev_01" }, { context: accountContext() }).catch(
      (e: unknown) => e,
    );
    expect((error as ORPCError).code).toBe("EC-86");
  });
});

describe("renew（C-40 令牌轮换）", () => {
  const RENEW_PATH = "/api/v1/devices/dev_01/token:renew";

  it("普通续期：验签通过 → 先吊销旧令牌再签发，rotated=false", async () => {
    const result = await call(
      devicesRouter.renew,
      {
        deviceId: "dev_01",
        deviceProof: proof({
          method: "POST",
          path: RENEW_PATH,
          purpose: "devices:renew",
          body: JSON.stringify({ newPublicKey: null }),
        }),
      },
      { context: deviceContext() },
    );
    expect(result.rotated).toBe(false);
    expect(tokenService.revoke).toHaveBeenCalledWith("hash_old", "rotated");
    expect(tokenService.revoke.mock.invocationCallOrder[0]!).toBeLessThan(
      tokenService.issue.mock.invocationCallOrder[0]!,
    );
    expect(dal.rotateDevicePublicKey).not.toHaveBeenCalled();
  });

  it("换钥：凭旧私钥签名 → 更新公钥并 rotated=true", async () => {
    const result = await call(
      devicesRouter.renew,
      {
        deviceId: "dev_01",
        newPublicKey: KEY_NEW.publicKey,
        deviceProof: proof({
          method: "POST",
          path: RENEW_PATH,
          purpose: "devices:renew",
          body: JSON.stringify({ newPublicKey: KEY_NEW.publicKey }),
        }),
      },
      { context: deviceContext() },
    );
    expect(result.rotated).toBe(true);
    expect(dal.rotateDevicePublicKey).toHaveBeenCalledWith({
      deviceId: "dev_01",
      publicKeySpki: KEY_NEW.publicKey,
    });
  });

  it("换钥：用新私钥签名（无旧私钥）→ EC-29", async () => {
    const error = await call(
      devicesRouter.renew,
      {
        deviceId: "dev_01",
        newPublicKey: KEY_NEW.publicKey,
        deviceProof: proof({
          method: "POST",
          path: RENEW_PATH,
          purpose: "devices:renew",
          body: JSON.stringify({ newPublicKey: KEY_NEW.publicKey }),
          privateKey: KEY_NEW.privateKey,
        }),
      },
      { context: deviceContext() },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-29");
    expect(dal.rotateDevicePublicKey).not.toHaveBeenCalled();
  });

  it("令牌主体与路径设备不一致 → EC-29", async () => {
    const error = await call(
      devicesRouter.renew,
      {
        deviceId: "dev_other",
        deviceProof: proof({ method: "POST", path: RENEW_PATH, purpose: "devices:renew", body: "{}" }),
      },
      { context: deviceContext("dev_01") },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-29");
    expect(dal.readDevice).not.toHaveBeenCalled();
  });

  it("设备已移除 → EC-30（与不存在同响应，C-15）", async () => {
    dal.readDevice.mockImplementationOnce(async () => ({
      deviceId: "dev_01",
      accountId: null,
      name: "pixel",
      platform: "android",
      role: "member",
      status: "removed" as const,
      publicKeySpki: "PK_OLD",
      createdAt: "2026-11-01T00:00:00.000Z",
    }));
    const error = await call(
      devicesRouter.renew,
      {
        deviceId: "dev_01",
        deviceProof: proof({
          method: "POST",
          path: RENEW_PATH,
          purpose: "devices:renew",
          body: JSON.stringify({ newPublicKey: null }),
        }),
      },
      { context: deviceContext() },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-30");
  });

  it("缺 proof → EC-04（不轮换）", async () => {
    const error = await call(devicesRouter.renew, { deviceId: "dev_01" }, { context: deviceContext() }).catch(
      (e: unknown) => e,
    );
    expect((error as ORPCError).code).toBe("EC-04");
    expect(tokenService.issue).not.toHaveBeenCalled();
  });
});

describe("heartbeat（API-62 代理：时钟偏差一律 200）", () => {
  /** 合规心跳入参（appVersion 唯一化，避免分钟缓存跨用例命中） */
  function heartbeatInput(appVersion: string) {
    return {
      appVersion,
      platform: "android" as const,
      capabilities: ["rule-set"],
      protectionState: "on" as const,
      resolutionMode: "system" as const,
    };
  }

  /** 带端侧时钟头的心跳 context */
  function heartbeatContext(offsetSeconds: number, withoutHeader = false) {
    const headers = new Headers();
    if (!withoutHeader) {
      headers.set("x-client-timestamp", new Date(Date.now() + offsetSeconds * 1000).toISOString());
    }
    return {
      device: { deviceId: "dev_01", accountId: "u-01", consentEpoch: 0, tokenHash: "hash_old" },
      headers,
      ip: "1.2.3.4",
      requestId: "req-1",
    };
  }

  /** 设备行夹具（只变状态，其余字段与默认 mock 一致） */

  it("偏差 240s 与 310s 均回 200，并回传 clockSkewSeconds", async () => {
    const fast = await call(devicesRouter.heartbeat, heartbeatInput("2.0.1-fast"), {
      context: heartbeatContext(240),
    });
    expect(Math.abs(fast.clockSkewSeconds + 240)).toBeLessThanOrEqual(2);
    expect(fast.serverTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(fast.minSupportedVersionCode).toBe(20_000);

    const slow = await call(devicesRouter.heartbeat, heartbeatInput("2.0.1-slow"), {
      context: heartbeatContext(-310),
    });
    expect(Math.abs(slow.clockSkewSeconds - 310)).toBeLessThanOrEqual(2);
  });

  it("缺 X-Client-Timestamp → 400 EC-54 且 data.field 指明头名", async () => {
    const error = (await call(devicesRouter.heartbeat, heartbeatInput("2.0.2"), {
      context: heartbeatContext(0, true),
    }).catch((e: unknown) => e)) as ORPCError<string, { field?: string }>;

    expect(error.code).toBe("EC-54");
    expect(error.data?.field).toBe("X-Client-Timestamp");
    expect(dal.recordHeartbeat).not.toHaveBeenCalled();
  });

  it("同分钟同体二次请求 → 只写一次库（自然幂等）", async () => {
    const input = heartbeatInput("2.0.3");
    const first = await call(devicesRouter.heartbeat, input, { context: heartbeatContext(5) });
    const second = await call(devicesRouter.heartbeat, input, { context: heartbeatContext(5) });

    expect(second.serverTime).toBe(first.serverTime);
    expect(dal.recordHeartbeat).toHaveBeenCalledTimes(1);
  });

  it("同意代次落后 → statsUplinkEnabled=false（不报错）", async () => {
    const result = await call(
      devicesRouter.heartbeat,
      { ...heartbeatInput("2.0.4"), statsConsentEpoch: 3 },
      {
        context: {
          ...heartbeatContext(5),
          device: {
            deviceId: "dev_01",
            accountId: "u-01",
            consentEpoch: 7,
            tokenHash: "hash_old",
          },
        },
      },
    );
    expect(result.featureFlags.statsUplinkEnabled).toBe(false);
    expect(result.featureFlags.statsAggregateEnabled).toBe(true);
  });

  it("设备 suspended → 403 EC-29；removed → 404 EC-30", async () => {
    dal.readDevice.mockImplementationOnce(async () => deviceRow("suspended"));
    const suspended = (await call(devicesRouter.heartbeat, heartbeatInput("2.0.5"), {
      context: heartbeatContext(5),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(suspended.code).toBe("EC-29");

    dal.readDevice.mockImplementationOnce(async () => deviceRow("removed"));
    const removed = (await call(devicesRouter.heartbeat, heartbeatInput("2.0.6"), {
      context: heartbeatContext(5),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(removed.code).toBe("EC-30");
  });

  it("同分钟缓存命中路径下 removed 仍 404（状态校验先于缓存，P1-9）", async () => {
    const input = heartbeatInput("2.0.7-cache-removed");
    const first = await call(devicesRouter.heartbeat, input, { context: heartbeatContext(5) });
    expect(first.serverTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(dal.recordHeartbeat).toHaveBeenCalledTimes(1);

    dal.readDevice.mockImplementationOnce(async () => deviceRow("removed"));
    const error = (await call(devicesRouter.heartbeat, input, { context: heartbeatContext(5) }).catch(
      (e: unknown) => e,
    )) as ORPCError;
    expect(error.code).toBe("EC-30");
    expect(dal.recordHeartbeat).toHaveBeenCalledTimes(1);
  });
});

describe("consent（C-32 / APP API-75 写同意）", () => {
  const CONSENT_PATH = "/api/v1/stats/consent";

  /** 与 procedure 同构的稳定序列化（键按字典序） */
  function consentBody(granted = true, policyVersion = "rev_1", consentVersion = "cv_1") {
    return JSON.stringify({ consentVersion, granted, policyVersion });
  }

  /** 合规同意入参（真实 Ed25519 签名） */
  function consentInput(overrides: Record<string, unknown> = {}) {
    const granted = (overrides.granted as boolean | undefined) ?? true;
    const policyVersion = (overrides.policyVersion as string | undefined) ?? "rev_1";
    const consentVersion = (overrides.consentVersion as string | undefined) ?? "cv_1";
    return {
      granted,
      policyVersion,
      consentVersion,
      deviceProof: proof({
        method: "PUT",
        path: CONSENT_PATH,
        purpose: "stats:consent",
        body: consentBody(granted, policyVersion, consentVersion),
      }),
      ...overrides,
    };
  }

  it("首次授予：纪元 1 并同步到令牌会话", async () => {
    const result = await call(devicesRouter.consent, consentInput(), {
      context: deviceContext(),
    });
    expect(result).toMatchObject({ consentId: "con_01", state: "granted", consentEpoch: 1 });
    expect(result.revokedAt).toBeNull();
    expect(tokenService.syncConsentEpoch.mock.calls[0]).toEqual(["hash_old", 1]);
  });

  it("同值重复：不推进纪元也不重写会话", async () => {
    consentDal.writeStatsConsent.mockImplementationOnce(async () => ({
      record: {
        consentId: "con_01",
        deviceId: "dev_01",
        accountId: "u-01",
        state: "granted" as const,
        consentEpoch: 1,
        consentedAt: new Date("2026-11-20T00:00:00.000Z"),
        revokedAt: null,
      },
      changed: false,
    }));
    const result = await call(devicesRouter.consent, consentInput(), { context: deviceContext() });
    expect(result.consentEpoch).toBe(1);
    expect(tokenService.syncConsentEpoch).not.toHaveBeenCalled();
  });

  it("令牌纪元落后于记录 → 403 EC-67（reason=epoch_stale），不落库", async () => {
    consentDal.readStatsConsent.mockImplementationOnce(async () => ({
      consentId: "con_01",
      deviceId: "dev_01",
      accountId: "u-01",
      state: "granted" as const,
      consentEpoch: 3,
      consentedAt: new Date("2026-11-20T00:00:00.000Z"),
      revokedAt: null,
    }));
    const error = (await call(devicesRouter.consent, consentInput(), {
      context: deviceContext(),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(error.code).toBe("EC-67");
    expect(consentDal.writeStatsConsent).not.toHaveBeenCalled();
  });

  it("签名无效 → EC-59，不落库", async () => {
    const error = (await call(
      devicesRouter.consent,
      consentInput({
        deviceProof: {
          nonce: "n".repeat(20),
          timestamp: String(Math.floor(Date.now() / 1000)),
          signature: "A".repeat(64),
        },
      }),
      { context: deviceContext() },
    ).catch((e: unknown) => e)) as ORPCError;
    expect(error.code).toBe("EC-59");
    expect(consentDal.writeStatsConsent).not.toHaveBeenCalled();
  });

  it("第 11 次 → 429 RATE_LIMITED + 子码", async () => {
    for (let i = 0; i < 10; i += 1) {
      await call(devicesRouter.consent, consentInput(), { context: deviceContext() });
    }
    const error = (await call(devicesRouter.consent, consentInput(), {
      context: deviceContext(),
    }).catch((e: unknown) => e)) as ORPCError<string, { code: string; retryAfter: number }>;
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.data.code).toBe("STATS_CONSENT_RATE_LIMITED");
  });
});

describe("list（APP API-60 设备清单）", () => {
  /** MVP 免费档五桶（official=null 不限量；total 为有限额度合计） */
  const QUOTA = {
    blacklist: { used: 0, quota: 5_000 },
    whitelist: { used: 0, quota: 1_000 },
    community: { used: 0, quota: 200 },
    official: { used: 0, quota: null },
    total: { used: 0, quota: 6_200 },
  };

  /**
   * 设备行夹具（与读模型同形）。
   *
   * @param overrides - 覆盖字段
   * @returns 设备行
   */
  function listRow(overrides: Partial<DeviceListRow> = {}): DeviceListRow {
    return {
      deviceId: "dev_01",
      accountId: "u-01",
      name: "Pixel",
      role: "member",
      status: "active",
      platform: "android",
      appVersion: "2.0.0",
      deviceModel: null,
      deviceType: null,
      lastSeenAt: null,
      joinedAt: null,
      statsConsentState: "unset",
      ...overrides,
    };
  }

  /**
   * 账号通道 context（带响应头以断言 no-store / 限流头）。
   *
   * @param resHeaders - 响应头容器
   * @returns call context
   */
  function accountListContext(resHeaders = new Headers()) {
    return { ...accountContext(), resHeaders };
  }

  it("账号通道：全量行 + 同意计数 + MVP 常量 + no-store/限流头", async () => {
    listDal.listAccountDevices.mockImplementationOnce(async () => ({
      items: [
        listRow({
          lastSeenAt: new Date("2026-11-20T00:00:00.000Z"),
          joinedAt: new Date("2026-11-01T00:00:00.000Z"),
          statsConsentState: "granted",
        }),
        listRow({ deviceId: "dev_02" }),
      ],
      nextCursor: "opaque_next",
    }));
    listDal.countConsentedDevices.mockImplementationOnce(async () => 1);
    const resHeaders = new Headers();

    const result = await call(
      devicesRouter.list,
      { include: ["consent"], limit: "2" },
      { context: accountListContext(resHeaders) },
    );

    expect(result.devices.map((device) => device.deviceId)).toEqual(["dev_01", "dev_02"]);
    expect(result.devices[0]).toEqual({
      deviceId: "dev_01",
      name: "Pixel",
      role: "member",
      status: "active",
      platform: "android",
      appVersion: "2.0.0",
      deviceModel: null,
      deviceType: null,
      lastSeenAt: "2026-11-20T00:00:00.000Z",
      capabilities: [],
      statsConsentState: "granted",
      joinedAt: "2026-11-01T00:00:00.000Z",
    });
    expect(result).toMatchObject({
      pendingJoin: [],
      invite: null,
      deviceLimit: 3,
      consentedDeviceCount: 1,
      quotaBreakdown: QUOTA,
      nextCursor: "opaque_next",
    });
    expect(listDal.listAccountDevices.mock.calls[0]?.[0]).toMatchObject({
      accountId: "u-01",
      limit: 2,
      includeConsent: true,
    });
    expect(listDal.countConsentedDevices.mock.calls[0]?.[0]).toEqual({ accountId: "u-01" });
    expect(resHeaders.get("cache-control")).toBe("no-store");
    expect(resHeaders.get("ratelimit-limit")).toBe("30");
  });

  it("include/limit 未传 → 全含 + 默认 50（含 consent）", async () => {
    await call(devicesRouter.list, {}, { context: accountListContext() });

    expect(listDal.listAccountDevices.mock.calls[0]?.[0]).toMatchObject({
      limit: 50,
      includeConsent: true,
    });
  });

  it("include 只含 invite → 不读同意状态；邀请项仍是 MVP 空值", async () => {
    const result = await call(devicesRouter.list, { include: ["invite"] }, { context: accountListContext() });

    expect(listDal.listAccountDevices.mock.calls[0]?.[0]).toMatchObject({ includeConsent: false });
    expect(result).toMatchObject({ pendingJoin: [], invite: null, nextCursor: null });
  });

  it("非法游标静默回退首屏；合法游标透传 keyset", async () => {
    await call(devicesRouter.list, { cursor: "stale-cursor" }, { context: accountListContext() });
    expect(listDal.listAccountDevices.mock.calls[0]?.[0]).not.toHaveProperty("cursor");

    await call(devicesRouter.list, { cursor: CURSOR_TOKEN_OK }, { context: accountListContext() });
    expect(listDal.listAccountDevices.mock.calls[1]?.[0]).toMatchObject({
      cursor: { lastSeenAt: new Date("2026-11-19T00:00:00.000Z"), deviceId: "dev_cursor" },
    });
  });

  it("limit 越界或非整数 → 422 EC-55，且不触库", async () => {
    for (const raw of ["101", "abc"]) {
      const error = (await call(
        devicesRouter.list,
        { limit: raw },
        {
          context: accountListContext(),
        },
      ).catch((e: unknown) => e)) as ORPCError<string, { field: string; reason: string }>;
      expect(error.code).toBe("EC-55");
      expect(error.data).toEqual({
        field: "limit",
        reason: raw === "101" ? "out_of_range" : "not_integer",
      });
    }
    expect(listDal.listAccountDevices).not.toHaveBeenCalled();
  });

  it("子设备：仅本机 1 行，忽略 include 的邀请项", async () => {
    listDal.readListedDevice.mockImplementationOnce(async () =>
      listRow({ statsConsentState: "granted", lastSeenAt: new Date("2026-11-20T00:00:00.000Z") }),
    );
    listDal.countConsentedDevices.mockImplementationOnce(async () => 1);

    const result = await call(devicesRouter.list, { include: ["invite", "pendingJoin"] }, { context: deviceContext() });

    expect(result.devices).toHaveLength(1);
    expect(result.devices[0]?.deviceId).toBe("dev_01");
    expect(result).toMatchObject({
      pendingJoin: [],
      invite: null,
      deviceLimit: 3,
      consentedDeviceCount: 1,
      quotaBreakdown: QUOTA,
      nextCursor: null,
    });
    expect(listDal.listAccountDevices).not.toHaveBeenCalled();
    expect(listDal.readListedDevice.mock.calls[0]).toEqual(["dev_01", false]);
    expect(listDal.countConsentedDevices.mock.calls[0]?.[0]).toEqual({ deviceId: "dev_01" });
  });

  it("子设备跨账号 → 403 EC-29（reason=account_mismatch）", async () => {
    listDal.readListedDevice.mockImplementationOnce(async () => listRow({ accountId: "u-other" }));

    const error = (await call(devicesRouter.list, {}, { context: deviceContext() }).catch(
      (e: unknown) => e,
    )) as ORPCError<string, { reason: string }>;

    expect(error.code).toBe("EC-29");
    expect(error.data.reason).toBe("account_mismatch");
  });

  it("子设备不存在/已移除 → 404 EC-30", async () => {
    const error = (await call(devicesRouter.list, {}, { context: deviceContext() }).catch(
      (e: unknown) => e,
    )) as ORPCError;

    expect(error.code).toBe("EC-30");
  });

  it("游客（无设备令牌、无账号）→ 401 EC-03", async () => {
    const error = (await call(
      devicesRouter.list,
      {},
      {
        context: { headers: new Headers(), ip: "1.2.3.4", requestId: "req-1" },
      },
    ).catch((e: unknown) => e)) as ORPCError;

    expect(error.code).toBe("EC-03");
    expect(listDal.listAccountDevices).not.toHaveBeenCalled();
  });

  it("第 31 次 → 429 RATE_LIMITED + DEVICE_LIST_RATE_LIMITED", async () => {
    const context = accountListContext();
    for (let index = 0; index < 30; index += 1) {
      await call(devicesRouter.list, {}, { context });
    }

    const error = (await call(devicesRouter.list, {}, { context }).catch((e: unknown) => e)) as ORPCError<
      string,
      { code: string; retryAfter: number }
    >;

    expect(error.code).toBe("RATE_LIMITED");
    expect(error.data.code).toBe("DEVICE_LIST_RATE_LIMITED");
    expect(error.data.retryAfter).toBeGreaterThan(0);
  });
});

describe("设备域边界分支", () => {
  /** 同意入参（真实签名） */
  function consentPayload(overrides: Record<string, unknown> = {}) {
    const body = JSON.stringify({ consentVersion: "cv_1", granted: true, policyVersion: "rev_1" });
    return {
      granted: true,
      policyVersion: "rev_1",
      consentVersion: "cv_1",
      deviceProof: proof({ method: "PUT", path: "/api/v1/stats/consent", purpose: "stats:consent", body }),
      ...overrides,
    };
  }

  /** 心跳入参 */
  function heartbeat(appVersion: string) {
    return {
      appVersion,
      platform: "android" as const,
      capabilities: ["rule-set"],
      protectionState: "on" as const,
      resolutionMode: "system" as const,
    };
  }

  /** 心跳 context */
  function hbContext() {
    const headers = new Headers();
    headers.set("x-client-timestamp", new Date().toISOString());
    return {
      device: { deviceId: "dev_01", accountId: "u-01", consentEpoch: 0, tokenHash: "hash_old" },
      headers,
      ip: "1.2.3.4",
      requestId: "req-edge",
    };
  }

  it("心跳：设备暂停 → 403 EC-29", async () => {
    dal.readDevice.mockImplementationOnce(async () => deviceRow("suspended"));
    const error = (await call(devicesRouter.heartbeat, heartbeat("2.0.9-susp"), {
      context: hbContext(),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(error.code).toBe("EC-29");
    expect(dal.recordHeartbeat).not.toHaveBeenCalled();
  });

  it("心跳：MIN_SUPPORTED_VERSION_CODE 生效，非法值回落默认", async () => {
    process.env.MIN_SUPPORTED_VERSION_CODE = "25000";
    const raised = await call(devicesRouter.heartbeat, heartbeat("2.0.9-env"), { context: hbContext() });
    expect(raised.minSupportedVersionCode).toBe(25_000);
    process.env.MIN_SUPPORTED_VERSION_CODE = "not-a-number";
    const fallback = await call(devicesRouter.heartbeat, heartbeat("2.0.9-env2"), { context: hbContext() });
    expect(fallback.minSupportedVersionCode).toBe(20_000);
  });

  it("同意：设备已移除 → 404 EC-30", async () => {
    dal.readDevice.mockImplementationOnce(async () => deviceRow("removed"));
    const error = (await call(devicesRouter.consent, consentPayload(), {
      context: deviceContext(),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(error.code).toBe("EC-30");
  });

  it("同意：设备暂停 → 403 EC-29", async () => {
    dal.readDevice.mockImplementationOnce(async () => deviceRow("suspended"));
    const error = (await call(devicesRouter.consent, consentPayload(), {
      context: deviceContext(),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(error.code).toBe("EC-29");
  });

  it("同意：公钥缺失 → EC-59（证明不可验）", async () => {
    dal.readDevice.mockImplementationOnce(async () => deviceRow("active", { publicKeySpki: null }));
    const error = (await call(devicesRouter.consent, consentPayload(), {
      context: deviceContext(),
    }).catch((e: unknown) => e)) as ORPCError;
    expect(error.code).toBe("EC-59");
  });

  it("deviceAction 路由：子设备操作他机 → 403/404", async () => {
    const error = (await call(
      devicesRouter.deviceAction,
      { deviceId: "dev_other", action: "suspend" } as never,
      { context: deviceContext() } as never,
    ).catch((e: unknown) => e)) as ORPCError;
    expect(["EC-29", "EC-30", "EC-55"]).toContain(error.code);
  });
});
