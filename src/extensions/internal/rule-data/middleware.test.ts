import { ORPCError } from "@orpc/server";

/**
 * appAuthMiddleware 单测（issue #110 §2.6）：mock ./app-auth 与 ./runtime，
 * 验证成功注入 context.app、AppAuthError → ORPCError 同码、非域错误原样上抛。
 */
import { describe, expect, it, mock } from "bun:test";

/** 与真实 AppAuthError 同形的替身（instanceof 语义来自同一 mock 模块） */
class FakeAppAuthError extends Error {
  public readonly code: "UNAUTHORIZED" | "FORBIDDEN_BANNED";

  constructor(code: "UNAUTHORIZED" | "FORBIDDEN_BANNED") {
    super(code === "UNAUTHORIZED" ? "未登录或凭证无效" : "账号已禁用");
    this.name = "AppAuthError";
    this.code = code;
  }
}

const AUTH_OK = {
  userId: "u-local-1",
  deviceId: "dev-1",
};

const mockAuthenticateAppRequest = mock(async () => AUTH_OK);
const mockDeps = {
  verifyJwt: async () => ({ payload: {} }),
  issuer: "https://auth.example.com/",
  audience: "cp-audience",
  findUserById: async () => ({ id: "u-local-1", banned: false }),
  isRevoked: async () => false,
  touchLastAuth: async () => {},
};

mock.module("./app-auth", () => ({
  AppAuthError: FakeAppAuthError,
  authenticateAppRequest: (...args: unknown[]) => mockAuthenticateAppRequest(...(args as [unknown])),
  createDefaultAppAuthDeps: () => mockDeps,
  extractBearerToken: (header: string | null) =>
    header?.startsWith("Bearer ") ? header.slice(7).trim() || null : null,
}));

mock.module("./runtime", () => ({
  getRuleDataRuntime: async () => ({ store: {}, storage: {} }),
}));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）——静态 import 无法满足
const { appAuthMiddleware } = await import("./middleware");

/** 模板 Context 形状的最小测试 context */
interface FakeContext {
  headers: Headers;
  ip: string;
  user: null;
  authType: "none";
  requestId: string;
}

/** 构造模板 Context 形状的最小 context */
function makeContext(authorization?: string, deviceId?: string): FakeContext {
  const headers = new Headers();
  if (authorization) headers.set("authorization", authorization);
  if (deviceId) headers.set("x-device-id", deviceId);
  return {
    headers,
    ip: "1.2.3.4",
    user: null,
    authType: "none",
    requestId: "req-1",
  };
}

/** 直调中间件（与 oRPC 中间件调用签名一致） */
async function runMiddleware(context: FakeContext) {
  return appAuthMiddleware({
    context: context as never,
    next: async (options?: { context?: unknown }) => options?.context,
    procedure: undefined,
    path: [""],
  } as never);
}

describe("appAuthMiddleware", () => {
  it("鉴权成功 → next 注入 context.app；Bearer/设备头透传 deps", async () => {
    const result = await runMiddleware(makeContext("Bearer tok-1", "dev-9"));
    expect(result).toEqual({ app: AUTH_OK });

    expect(mockAuthenticateAppRequest).toHaveBeenCalledTimes(1);
    expect(mockAuthenticateAppRequest.mock.calls[0]![0]).toMatchObject({
      bearerToken: "tok-1",
      deviceId: "dev-9",
      verifyJwt: mockDeps.verifyJwt,
      issuer: mockDeps.issuer,
      audience: mockDeps.audience,
      findUserById: mockDeps.findUserById,
      isRevoked: mockDeps.isRevoked,
      touchLastAuth: mockDeps.touchLastAuth,
      clientIp: "1.2.3.4",
      requestId: "req-1",
      userAgent: null,
    });
  });

  it("无 authorization 头 → bearerToken null 仍透传（判定在 adapter）", async () => {
    await runMiddleware(makeContext());
    expect(mockAuthenticateAppRequest.mock.calls.at(-1)![0]).toMatchObject({
      bearerToken: null,
      deviceId: null,
    });
  });

  it("AppAuthError(UNAUTHORIZED) → ORPCError 同码同消息", async () => {
    mockAuthenticateAppRequest.mockImplementationOnce(async () => {
      throw new FakeAppAuthError("UNAUTHORIZED");
    });
    const error = await runMiddleware(makeContext("Bearer bad")).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError).code).toBe("UNAUTHORIZED");
    expect((error as ORPCError).message).toBe("未登录或凭证无效");
  });

  it("AppAuthError(FORBIDDEN_BANNED) → ORPCError 同码", async () => {
    mockAuthenticateAppRequest.mockImplementationOnce(async () => {
      throw new FakeAppAuthError("FORBIDDEN_BANNED");
    });
    const error = await runMiddleware(makeContext("Bearer banned")).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError).code).toBe("FORBIDDEN_BANNED");
  });

  it("非 AppAuthError → 原样上抛（不吞不转）", async () => {
    const boom = new Error("jwks offline");
    mockAuthenticateAppRequest.mockImplementationOnce(async () => {
      throw boom;
    });
    const error = await runMiddleware(makeContext("Bearer x")).catch((e: unknown) => e);
    expect(error).toBe(boom);
  });
});
