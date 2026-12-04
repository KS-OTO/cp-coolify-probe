/**
 * deviceAuthMiddleware 单测（P1-04）：设备令牌通道 fail-closed。
 *
 * mock ./runtime 提供 fake tokenService；Bearer 解析走真实 app-auth 的
 * `extractBearerToken`（纯函数，无外部依赖，但 app-auth 模块会牵连 db，
 * 故一并替身且保持同形实现）。
 */
import { ORPCError } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

const VALID_TOKEN = "dst_valid";

const mockVerify = mock(async (token: string) =>
  token === VALID_TOKEN ? { deviceId: "dev_01", accountId: null, consentEpoch: 0, tokenHash: "hash_01" } : null,
);

/** 失效原因（默认 unknown：普通无效令牌） */
const mockExplain = mock(async (_token: string): Promise<{ status: string; reason: string | null }> => ({
  status: "unknown",
  reason: null,
}));

mock.module("./runtime", () => ({
  getDevicesRuntime: async () => ({ tokenService: { verify: mockVerify, explain: mockExplain } }),
}));

mock.module("../rule-data/app-auth", () => ({
  extractBearerToken: (header: string | null) =>
    header?.startsWith("Bearer ") ? header.slice(7).trim() || null : null,
}));

/** 账号通道替身（真实实现依赖 Casdoor JWKS） */
const mockResolveAppAuth = mock(async () => ({
  userId: "user_01",
  deviceId: null,
}));

mock.module("../rule-data/middleware", () => ({
  resolveAppAuth: mockResolveAppAuth,
  appAuthMiddleware: async () => {
    throw new Error("双通道中间件不应调用 appAuthMiddleware");
  },
}));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）
const { deviceAuthMiddleware, deviceOrAccountAuthMiddleware } = await import("./middleware");

/** 最小 Context 形状 */
function makeContext(authorization?: string) {
  const headers = new Headers();
  if (authorization !== undefined) headers.set("authorization", authorization);
  return {
    headers,
    ip: "1.2.3.4",
    user: null,
    authType: "none" as const,
    requestId: "req-1",
  };
}

/**
 * 直调中间件（与 oRPC 中间件调用签名一致）。
 *
 * @param context - 最小 context
 * @returns `next` 注入的上下文
 */
async function runMiddleware(context: ReturnType<typeof makeContext>) {
  return deviceAuthMiddleware({
    context: context as never,
    next: async (options?: { context?: unknown }) => options?.context,
    procedure: undefined,
    path: [""],
  } as never);
}

beforeEach(() => {
  mockVerify.mockClear();
});

describe("deviceAuthMiddleware", () => {
  it("有效令牌 → 注入 context.device，不外泄令牌明文", async () => {
    const result = await runMiddleware(makeContext(`Bearer ${VALID_TOKEN}`));
    expect(result).toEqual({
      device: { deviceId: "dev_01", accountId: null, consentEpoch: 0, tokenHash: "hash_01" },
    });
    expect(JSON.stringify(result)).not.toContain(VALID_TOKEN);
  });

  it("无 authorization 头 → 401 EC-04（不降级匿名）", async () => {
    const error = await runMiddleware(makeContext()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError).code).toBe("EC-04");
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("非 Bearer 方案 → 401", async () => {
    const error = await runMiddleware(makeContext(`Basic ${VALID_TOKEN}`)).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-04");
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("令牌无效/过期/已吊销（verify → null）→ 401", async () => {
    const error = await runMiddleware(makeContext("Bearer dst_revoked")).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-04");
    expect(mockVerify).toHaveBeenCalledWith("dst_revoked");
  });
});

describe("deviceAuthMiddleware 失效分流（P1-05）", () => {
  it("suspended → 401 EC-04 且 data.hint=deviceState", async () => {
    mockExplain.mockImplementationOnce(async () => ({ status: "revoked", reason: "suspended" }));
    const error = (await runMiddleware(makeContext("Bearer dst_suspended")).catch((e: unknown) => e)) as ORPCError<
      string,
      { hint?: string }
    >;

    expect(error.code).toBe("EC-04");
    expect(error.data?.hint).toBe("deviceState");
  });

  it("removed → 404 EC-30（与不存在同响应）", async () => {
    mockExplain.mockImplementationOnce(async () => ({ status: "revoked", reason: "removed" }));
    const error = (await runMiddleware(makeContext("Bearer dst_removed")).catch((e: unknown) => e)) as ORPCError;

    expect(error.code).toBe("EC-30");
  });

  it("滑动 TTL 到期 → 401 EC-04 且 data.hint=device_expired", async () => {
    mockExplain.mockImplementationOnce(async () => ({ status: "expired", reason: null }));
    const error = (await runMiddleware(makeContext("Bearer dst_expired")).catch((e: unknown) => e)) as ORPCError<
      string,
      { hint?: string }
    >;

    expect(error.code).toBe("EC-04");
    expect(error.data?.hint).toBe("device_expired");
  });
});

/**
 * 直调双通道中间件。
 *
 * @param context - 最小 context
 * @returns `next` 注入的上下文
 */
async function runDual(context: ReturnType<typeof makeContext>) {
  return deviceOrAccountAuthMiddleware({
    context: context as never,
    next: async (options?: { context?: unknown }) => options?.context,
    procedure: undefined,
    path: [""],
  } as never);
}

describe("deviceOrAccountAuthMiddleware（P1-08 双通道）", () => {
  it("`dst_` 前缀 → 设备通道，账号通道不被调用", async () => {
    const result = await runDual(makeContext(`Bearer ${VALID_TOKEN}`));

    expect(result).toMatchObject({ device: { deviceId: "dev_01" }, app: null });
    expect(mockResolveAppAuth).not.toHaveBeenCalled();
  });

  it("非 `dst_` 令牌 → 账号通道，设备验签不被调用", async () => {
    mockVerify.mockClear();
    const result = await runDual(makeContext("Bearer sub_123"));

    expect(result).toMatchObject({
      device: null,
      app: { userId: "user_01", deviceId: null },
    });
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("账号通道失败直接上抛，不降级为设备通道", async () => {
    mockResolveAppAuth.mockImplementationOnce(async () => {
      throw new Error("账号令牌无效");
    });
    mockVerify.mockClear();

    const error = await runDual(makeContext("Bearer bad_jwt")).catch((thrown: unknown) => thrown);
    expect((error as Error).message).toBe("账号令牌无效");
    expect(mockVerify).not.toHaveBeenCalled();
  });
});
