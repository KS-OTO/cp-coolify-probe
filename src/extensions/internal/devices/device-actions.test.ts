import { ORPCError } from "@orpc/server";

/**
 * 设备动作单测（APP API-61）。
 *
 * 覆盖鉴权矩阵、一次性材料、「重放不二次签发」与幂等冲突映射；
 * ID 生成与 SQL 形状不做断言。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

/** 设备生命周期替身 */
const lifecycleState = {
  byId: new Map<string, Record<string, unknown>>(),
};

/** 动作执行记录替身 */
const calls = {
  transitions: [] as Record<string, unknown>[],
  resumeCodes: [] as Record<string, unknown>[],
  cleared: [] as string[],
  closed: [] as Record<string, unknown>[],
  revoked: [] as { deviceId: string; reason: string }[],
  audits: [] as Record<string, unknown>[],
  issued: [] as { deviceId: string; consentEpoch: number }[],
};

/** 幂等替身模式 */
const idem = {
  mode: "fresh" as "fresh" | "replay" | "conflict",
  cached: null as unknown,
};

/** 事务替身（设备动作只用透传） */
const fakeClient = { tag: "tx" } as unknown as Record<string, never>;

class FakeIdempotencyError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";
}

mock.module("@/data/devices", () => ({
  readDeviceLifecycle: async (deviceId: string) => lifecycleState.byId.get(deviceId) ?? null,
  transitionDeviceStatus: async (input: Record<string, unknown>) => {
    calls.transitions.push(input);
  },
  writeResumeCode: async (input: Record<string, unknown>) => {
    calls.resumeCodes.push(input);
  },
  clearResumeCode: async (input: { deviceId: string }) => {
    calls.cleared.push(input.deviceId);
  },
  closeAccountLink: async (input: Record<string, unknown>) => {
    calls.closed.push(input);
  },
}));

mock.module("@/data/idempotency", () => ({
  IdempotencyDomainError: FakeIdempotencyError,
  runIdempotent: async (input: { run: (client: unknown) => Promise<{ code: string; body: unknown }> }) => {
    if (idem.mode === "conflict") throw new FakeIdempotencyError("同一幂等键携带了不同请求");
    if (idem.mode === "replay") return { code: "OK", body: idem.cached, replayed: true };
    const result = await input.run(fakeClient);
    idem.cached = result.body;
    return { ...result, replayed: false };
  },
}));

mock.module("@/data/consent", () => ({
  readStatsConsent: async () => ({ consentEpoch: 4 }),
}));

mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: async (event: Record<string, unknown>) => {
    calls.audits.push(event);
  },
}));

mock.module("./runtime", () => ({
  getDevicesRuntime: async () => ({
    tokenService: {
      issue: async (input: { deviceId: string; consentEpoch: number }) => {
        calls.issued.push({ deviceId: input.deviceId, consentEpoch: input.consentEpoch });
        return { token: "dst_new", expiresAt: new Date("2027-03-01T00:00:00.000Z") };
      },
      revokeDevice: async (deviceId: string, reason: string) => {
        calls.revoked.push({ deviceId, reason });
        return new Date("2026-11-20T00:00:00.000Z");
      },
    },
  }),
}));

/** 验签调用的入参记录（`#63` 断言 canonical 参数） */
const proofCalls: Record<string, unknown>[] = [];

mock.module("./device-proof", () => ({
  assertProof: (input: Record<string, unknown>) => {
    proofCalls.push(input);
  },
}));

mock.module("./device-action-rate-limit", () => ({
  assertDeviceActionRateLimit: () => undefined,
}));

const { handleDeviceAction } = await import("./device-actions");

/** 被测模块的上下文类型 */
type DeviceActionContext = import("./device-actions").DeviceActionContext;

/**
 * 账号通道管理证明夹具（`#63`：purpose `devices:manage`）。
 *
 * 真实验签由 `device-proof.test.ts` 覆盖，本文件只断言网关把哪些参数交给验签器。
 */
const MANAGE_PROOF = { nonce: "nonce_manage_0001", timestamp: "1763680000", signature: "sig_manage_0001" };
/** 合法 UUIDv7 */
const KEY = "0192f0c0-0000-7000-8000-0000000000aa";

/**
 * 构造上下文。
 *
 * @param options - 通道与请求头
 * @returns 双通道上下文替身
 */
function makeContext(options: {
  device?: { deviceId: string; tokenHash: string };
  app?: { userId: string; deviceId: string | null };
  idempotencyKey?: string | null;
}): DeviceActionContext {
  const headers = new Headers();
  const key = options.idempotencyKey === undefined ? KEY : options.idempotencyKey;
  if (key !== null) headers.set("idempotency-key", key);
  return {
    headers,
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_test",
    user: null,
    authType: "none",
    device:
      options.device === undefined
        ? null
        : {
            deviceId: options.device.deviceId,
            accountId: "user_1",
            consentEpoch: 0,
            tokenHash: options.device.tokenHash,
          },
    app:
      options.app === undefined
        ? null
        : {
            userId: options.app.userId,
            deviceId: options.app.deviceId,
          },
  } as unknown as DeviceActionContext;
}

/**
 * 断言抛出指定契约错误。
 *
 * @param promise - 待执行调用
 * @param code - 期望错误码
 * @returns 错误对象
 */
async function expectOrpcError(promise: Promise<unknown>, code: string): Promise<ORPCError<string, unknown>> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError<string, unknown>).code).toBe(code);
  return error as ORPCError<string, unknown>;
}

beforeEach(() => {
  lifecycleState.byId.clear();
  lifecycleState.byId.set("dev_a", {
    deviceId: "dev_a",
    accountId: "user_1",
    role: "member",
    status: "active",
    resumeCodeHash: null,
    resumeCodeExpiresAt: null,
    publicKeySpki: "spki_a",
    slotHeld: true,
  });
  lifecycleState.byId.set("dev_suspended", {
    deviceId: "dev_suspended",
    accountId: "user_1",
    role: "member",
    status: "suspended",
    resumeCodeHash: "hash_of_code",
    resumeCodeExpiresAt: new Date("2026-11-21T00:00:00.000Z"),
    publicKeySpki: "spki_a",
    slotHeld: true,
  });
  lifecycleState.byId.set("dev_master", {
    deviceId: "dev_master",
    accountId: "user_1",
    role: "master",
    status: "active",
    resumeCodeHash: null,
    resumeCodeExpiresAt: null,
    publicKeySpki: "spki_master",
    slotHeld: true,
  });
  for (const key of Object.keys(calls) as (keyof typeof calls)[]) calls[key].length = 0;
  proofCalls.length = 0;
  idem.mode = "fresh";
  idem.cached = null;
});

describe("handleDeviceAction — 鉴权矩阵", () => {
  it("子设备移除自己 → 403 EC-29（只能 resume/leave）", async () => {
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "remove", releaseSlot: true },
        makeContext({ device: { deviceId: "dev_a", tokenHash: "hash_a" } }),
      ),
      "EC-29",
    );
  });

  it("子设备操作他人设备 → 403 EC-29（越权与不存在同响应）", async () => {
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_suspended", action: "leave", releaseSlot: true },
        makeContext({ device: { deviceId: "dev_a", tokenHash: "hash_a" } }),
      ),
      "EC-29",
    );
  });

  it("主控 leave → 403 EC-29", async () => {
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "leave", releaseSlot: true },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
      ),
      "EC-29",
    );
  });

  it("主控 remove 自己 → 403 EC-31", async () => {
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "remove", releaseSlot: true },
        makeContext({ app: { userId: "user_1", deviceId: "dev_a" } }),
      ),
      "EC-31",
    );
  });

  it("跨账号设备 → 404 EC-30", async () => {
    lifecycleState.byId.set("dev_other", {
      deviceId: "dev_other",
      accountId: "user_2",
      role: "member",
      status: "active",
      resumeCodeHash: null,
      resumeCodeExpiresAt: null,
      publicKeySpki: null,
      slotHeld: true,
    });
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_other", action: "remove", releaseSlot: true },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
      ),
      "EC-30",
    );
  });

  it("已移除设备 → 404 EC-30", async () => {
    lifecycleState.byId.set("dev_gone", {
      deviceId: "dev_gone",
      accountId: "user_1",
      role: "member",
      status: "removed",
      resumeCodeHash: null,
      resumeCodeExpiresAt: null,
      publicKeySpki: null,
      slotHeld: false,
    });
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_gone", action: "remove", releaseSlot: true },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
      ),
      "EC-30",
    );
  });
});

describe("handleDeviceAction — 幂等键", () => {
  it("缺 Idempotency-Key → 422 EC-55 且指向字段", async () => {
    const error = await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "remove", releaseSlot: true },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" }, idempotencyKey: null }),
      ),
      "EC-55",
    );
    expect((error.data as { field: string }).field).toBe("Idempotency-Key");
  });

  it("非 UUIDv7 → 422 EC-55", async () => {
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "remove", releaseSlot: true, deviceProof: MANAGE_PROOF },
        makeContext({
          app: { userId: "user_1", deviceId: "dev_master" },
          idempotencyKey: "0192f0c0-0000-4000-8000-0000000000aa",
        }),
      ),
      "EC-55",
    );
  });

  it("同键异体 → 409 EC-98", async () => {
    idem.mode = "conflict";
    await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "remove", releaseSlot: true, deviceProof: MANAGE_PROOF },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
      ),
      "EC-98",
    );
  });
});

describe("handleDeviceAction — 账号通道验签（#63 devices:manage）", () => {
  it("缺 deviceProof → 422 EC-55，且不迁移不改状态", async () => {
    const error = await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "suspend", releaseSlot: true },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
      ),
      "EC-55",
    );
    expect((error.data as { field: string }).field).toBe("deviceProof");
    expect(calls.transitions).toHaveLength(0);
    expect(proofCalls).toHaveLength(0);
  });

  it("验签入参：purpose devices:manage + DELETE 目标路径 + 调用者自家公钥", async () => {
    await handleDeviceAction(
      { deviceId: "dev_a", action: "remove", releaseSlot: true, deviceProof: MANAGE_PROOF },
      makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
    );

    expect(proofCalls).toEqual([
      {
        method: "DELETE",
        path: "/api/v1/devices/dev_a",
        purpose: "devices:manage",
        body: "",
        publicKeySpki: "spki_master",
        proof: MANAGE_PROOF,
        invalidCode: "EC-59",
      },
    ]);
  });

  it("调用者设备未登记公钥 → 422 EC-55", async () => {
    lifecycleState.byId.set("dev_master", {
      deviceId: "dev_master",
      accountId: "user_1",
      role: "master",
      status: "active",
      resumeCodeHash: null,
      resumeCodeExpiresAt: null,
      publicKeySpki: null,
      slotHeld: true,
    });
    const error = await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_a", action: "remove", releaseSlot: true, deviceProof: MANAGE_PROOF },
        makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
      ),
      "EC-55",
    );
    expect((error.data as { field: string }).field).toBe("deviceProof");
    expect(calls.transitions).toHaveLength(0);
  });

  it("子设备通道不做 manage 验签（令牌 + 自救码即凭证）", async () => {
    await handleDeviceAction(
      { deviceId: "dev_a", action: "leave", releaseSlot: true },
      makeContext({ device: { deviceId: "dev_a", tokenHash: "hash_a" } }),
    );
    expect(proofCalls).toHaveLength(0);
  });
});

describe("handleDeviceAction — 动作效果", () => {
  it("suspend：CAS 迁移 + 吊销会话 + 下发一次性自救码（只存哈希）", async () => {
    const result = await handleDeviceAction(
      { deviceId: "dev_a", action: "suspend", releaseSlot: true, deviceProof: MANAGE_PROOF },
      makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
    );

    expect(result.status).toBe("suspended");
    expect(result.sessionRevokedAt).toBe("2026-11-20T00:00:00.000Z");
    expect(result.resumeCode).toMatch(/^rc_/);
    expect(calls.transitions[0]).toMatchObject({
      deviceId: "dev_a",
      from: ["active"],
      to: "suspended",
      releaseSlot: false,
    });
    expect(calls.revoked).toEqual([{ deviceId: "dev_a", reason: "suspended" }]);
    const written = calls.resumeCodes[0] as { hash: string };
    expect(written.hash).toHaveLength(64);
    expect(written.hash).not.toBe(result.resumeCode);
    expect(calls.audits[0]?.action).toBe("device.suspend");
  });

  it("remove：迁移到 removed + 释放额度 + 关闭绑定 + 吊销会话", async () => {
    const result = await handleDeviceAction(
      { deviceId: "dev_a", action: "remove", releaseSlot: true, deviceProof: MANAGE_PROOF },
      makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
    );

    expect(result.removed).toBe(true);
    expect(result.releasedSlot).toBe(true);
    expect(calls.transitions[0]).toMatchObject({ from: ["active", "suspended"], to: "removed" });
    expect(calls.closed[0]).toMatchObject({ deviceId: "dev_a", to: "removed" });
    expect(calls.revoked).toEqual([{ deviceId: "dev_a", reason: "removed" }]);
  });

  it("leave：子设备退出，绑定标 left", async () => {
    const result = await handleDeviceAction(
      { deviceId: "dev_a", action: "leave", releaseSlot: true },
      makeContext({ device: { deviceId: "dev_a", tokenHash: "hash_a" } }),
    );

    expect(result.removed).toBe(true);
    expect(calls.closed[0]).toMatchObject({ to: "left" });
    expect(calls.revoked).toEqual([{ deviceId: "dev_a", reason: "left" }]);
  });

  it("resume（主控通道）：迁移回 active + 清码 + 新签令牌继承同意纪元", async () => {
    const result = await handleDeviceAction(
      { deviceId: "dev_suspended", action: "resume", releaseSlot: true, deviceProof: MANAGE_PROOF },
      makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
    );

    expect(result.status).toBe("active");
    expect(calls.transitions[0]).toMatchObject({ from: ["suspended"], to: "active" });
    expect(calls.cleared).toEqual(["dev_suspended"]);
    expect(result.deviceToken).toEqual({
      value: "dst_new",
      expiresAt: "2027-03-01T00:00:00.000Z",
    });
    expect(calls.issued).toEqual([{ deviceId: "dev_suspended", consentEpoch: 4 }]);
  });

  it("resume（子设备通道）：缺自救码 → 422 EC-55", async () => {
    const error = await expectOrpcError(
      handleDeviceAction(
        { deviceId: "dev_suspended", action: "resume", releaseSlot: true },
        makeContext({ device: { deviceId: "dev_suspended", tokenHash: "hash_b" } }),
      ),
      "EC-55",
    );
    expect((error.data as { field: string }).field).toBe("deviceProof");
    expect(calls.transitions).toHaveLength(0);
  });

  it("resume（子设备通道）：自救码过期 → 410 EC-903，不迁移不改状态", async () => {
    lifecycleState.byId.set("dev_suspended", {
      deviceId: "dev_suspended",
      accountId: "user_1",
      role: "member",
      status: "suspended",
      resumeCodeHash: "hash_of_code",
      resumeCodeExpiresAt: new Date("2026-01-01T00:00:00.000Z"),
      publicKeySpki: "spki_a",
      slotHeld: true,
    });
    const error = await expectOrpcError(
      handleDeviceAction(
        {
          deviceId: "dev_suspended",
          action: "resume",
          releaseSlot: true,
          resumeCode: "rc_expired",
          deviceProof: { nonce: "n".repeat(32), timestamp: "1763680000", signature: "s".repeat(64) },
        },
        makeContext({ device: { deviceId: "dev_suspended", tokenHash: "hash_b" } }),
      ),
      "EC-903",
    );
    expect((error.data as { reason: string }).reason).toBe("resume_code_expired");
    expect(calls.transitions).toHaveLength(0);
  });

  it("重放：不回自救码、不二次签发令牌", async () => {
    idem.mode = "replay";
    idem.cached = {
      status: "suspended",
      removed: false,
      sessionRevokedAt: null,
      resumeCode: null,
      deviceToken: null,
      releasedSlot: false,
      replayed: false,
      effectiveAt: "2026-11-20T00:00:00.000Z",
    };
    const result = await handleDeviceAction(
      { deviceId: "dev_a", action: "suspend", releaseSlot: true, deviceProof: MANAGE_PROOF },
      makeContext({ app: { userId: "user_1", deviceId: "dev_master" } }),
    );

    expect(result.replayed).toBe(true);
    expect(result.resumeCode).toBeNull();
    expect(result.deviceToken).toBeNull();
    expect(calls.resumeCodes).toHaveLength(0);
    expect(calls.issued).toHaveLength(0);
  });
});
