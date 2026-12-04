import { exportJWK, generateKeyPair, SignJWT } from "jose";

/**
 * App 鉴权 adapter 单测（issue #181 身份收敛后）。
 *
 * 覆盖：本地 JWKS 验签、`sub=users.id` 直查、封禁/撤销、审计稳定码、
 * `last_auth_at` 节流写、Bearer 提取、生产依赖装配。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import {
  authenticateAppRequest,
  createDefaultAppAuthDeps,
  extractBearerToken,
  type AppAuthDeps,
  type VerifyJwt,
} from "./app-auth";

const USER = { id: "user-1", banned: false };

const dbLimit = mock(async () => [] as unknown[]);
const dbWhere = mock(() => ({ limit: dbLimit }));
const dbFrom = mock(() => ({ where: dbWhere }));
const dbSelect = mock(() => ({ from: dbFrom }));
const touchUserLastAuth = mock(async () => {});
const insertLoginLog = mock(async () => {});
const observeAuditWriteFailure = mock(() => {});
const getUserAuthStatus = mock(async () => ({
  banned: false,
  role: "normal-user",
  roleEnabled: true,
  twoFactorEnabled: false,
}));

mock.module("@/db", () => ({ db: { select: dbSelect } }));
mock.module("@/data/account-status", () => ({ isAccountBlocked: async () => false }));
mock.module("@/data/users", () => ({ getUserAuthStatus }));
mock.module("@/data/users-last-auth", () => ({ touchUserLastAuth }));
mock.module("@/data/audit-logs", () => ({ insertLoginLog, observeAuditWriteFailure }));

/** 通过路径的默认依赖（按需覆写） */
function makeDeps(overrides: Partial<AppAuthDeps> = {}): AppAuthDeps {
  const verifyJwt: VerifyJwt = async () => ({
    payload: { sub: "user-1", iss: "https://auth.example.com", aud: "app" },
  });
  return {
    bearerToken: "fake.jwt.token",
    deviceId: "device-abc",
    verifyJwt,
    issuer: "https://auth.example.com",
    audience: "app",
    findUserById: async () => USER,
    isRevoked: async () => false,
    touchLastAuth: async () => {},
    audit: async () => {},
    ...overrides,
  };
}

describe("authenticateAppRequest", () => {
  it("验签通过 + sub 命中 users.id → 返回 userId 与 deviceId", async () => {
    const ctx = await authenticateAppRequest(makeDeps());
    expect(ctx).toEqual({ userId: "user-1", deviceId: "device-abc" });
  });

  it("无 token → 401 + APP_AUTH_NO_TOKEN", async () => {
    const events: unknown[] = [];
    await expect(
      authenticateAppRequest(makeDeps({ bearerToken: null, audit: async (e) => void events.push(e) })),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(events).toEqual([{ outcome: "error", code: "APP_AUTH_NO_TOKEN" }]);
  });

  it("验签失败 → 401 + APP_AUTH_SIGNATURE_INVALID", async () => {
    const events: unknown[] = [];
    await expect(
      authenticateAppRequest(
        makeDeps({
          verifyJwt: async () => {
            throw new Error("bad signature");
          },
          audit: async (e) => void events.push(e),
        }),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(events).toEqual([{ outcome: "error", code: "APP_AUTH_SIGNATURE_INVALID" }]);
  });

  it("缺少 sub → 401 + APP_AUTH_CLAIMS_MISMATCH", async () => {
    const events: unknown[] = [];
    await expect(
      authenticateAppRequest(
        makeDeps({
          verifyJwt: async () => ({ payload: {} }),
          audit: async (e) => void events.push(e),
        }),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(events).toEqual([{ outcome: "error", code: "APP_AUTH_CLAIMS_MISMATCH" }]);
  });

  it("sub 无本地用户 → 401 + APP_AUTH_UNKNOWN_USER", async () => {
    const events: unknown[] = [];
    await expect(
      authenticateAppRequest(
        makeDeps({
          findUserById: async () => null,
          audit: async (e) => void events.push(e),
        }),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(events).toEqual([{ outcome: "error", code: "APP_AUTH_UNKNOWN_USER" }]);
  });

  it("本地封禁 → 403 + APP_AUTH_BANNED", async () => {
    const events: unknown[] = [];
    await expect(
      authenticateAppRequest(
        makeDeps({
          findUserById: async () => ({ id: "user-1", banned: true }),
          audit: async (e) => void events.push(e),
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN_BANNED" });
    expect(events).toEqual([{ outcome: "error", code: "APP_AUTH_BANNED", userId: "user-1" }]);
  });

  it("角色被禁用 → 403 + APP_AUTH_BANNED（与后台即时失效同口径）", async () => {
    const events: unknown[] = [];
    await expect(
      authenticateAppRequest(
        makeDeps({
          findUserById: async () => ({ id: "user-1", banned: false, roleEnabled: false }),
          audit: async (e) => void events.push(e),
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN_BANNED" });
    expect(events).toEqual([{ outcome: "error", code: "APP_AUTH_BANNED", userId: "user-1" }]);
  });

  it("撤销短名单命中 → 403", async () => {
    await expect(authenticateAppRequest(makeDeps({ isRevoked: async () => true }))).rejects.toMatchObject({
      code: "FORBIDDEN_BANNED",
    });
  });

  it("成功审计 + 节流写 last_auth_at；写失败不阻断", async () => {
    const events: unknown[] = [];
    const touch = mock(async () => {
      throw new Error("db down");
    });
    const ctx = await authenticateAppRequest(
      makeDeps({
        touchLastAuth: touch,
        audit: async (e) => void events.push(e),
      }),
    );
    expect(ctx.userId).toBe("user-1");
    expect(touch).toHaveBeenCalledTimes(1);
    expect(events).toEqual([{ outcome: "success", code: "APP_AUTH_OK", userId: "user-1", deviceId: "device-abc" }]);
  });

  it("deviceId 超 64 字符归一为 null", async () => {
    const ctx = await authenticateAppRequest(makeDeps({ deviceId: "x".repeat(65) }));
    expect(ctx.deviceId).toBeNull();
  });
});

describe("默认审计与生产依赖", () => {
  it("默认审计写 login_logs；失败按 IP 10s 内最多 5 条", async () => {
    await authenticateAppRequest(makeDeps({ audit: undefined, clientIp: "203.0.113.1" }));
    expect(insertLoginLog).toHaveBeenCalledWith(expect.objectContaining({ result: "success", userId: "user-1" }));

    insertLoginLog.mockClear();
    for (let index = 0; index < 7; index += 1) {
      await expect(
        authenticateAppRequest(makeDeps({ audit: undefined, bearerToken: null, clientIp: "203.0.113.2" })),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
    expect(insertLoginLog).toHaveBeenCalledTimes(5);
    expect(insertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ result: "error", failReason: "APP_AUTH_NO_TOKEN" }),
    );
  });

  it("审计写失败被 observeAuditWriteFailure 吞掉，不阻断鉴权", async () => {
    insertLoginLog.mockImplementationOnce(async () => {
      throw new Error("db down");
    });
    await expect(
      authenticateAppRequest(makeDeps({ audit: undefined, clientIp: "203.0.113.3" })),
    ).resolves.toMatchObject({ userId: "user-1" });
    expect(observeAuditWriteFailure).toHaveBeenCalledWith("app-auth-audit:APP_AUTH_OK", expect.any(Error));
  });

  it("失败审计桶超过上限时清理过期桶", async () => {
    for (let index = 0; index < 5_001; index += 1) {
      await authenticateAppRequest(
        makeDeps({
          audit: undefined,
          bearerToken: null,
          clientIp: `10.0.${index >> 8}.${index & 255}`,
        }),
      ).catch(() => undefined);
    }
    await expect(
      authenticateAppRequest(makeDeps({ audit: undefined, bearerToken: null, clientIp: "10.255.255.255" })),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("默认依赖：users.id 实时状态、撤销缓存、last_auth_at 写入", async () => {
    const deps = createDefaultAppAuthDeps();
    getUserAuthStatus.mockResolvedValueOnce({
      banned: false,
      role: "normal-user",
      roleEnabled: true,
      twoFactorEnabled: false,
    });
    await expect(deps.findUserById("u1")).resolves.toEqual({
      id: "u1",
      banned: false,
      roleEnabled: true,
    });
    getUserAuthStatus.mockResolvedValueOnce(null);
    await expect(deps.findUserById("u2")).resolves.toBeNull();

    dbLimit.mockResolvedValueOnce([{ userId: "u-rev" }]);
    await expect(deps.isRevoked("u-rev")).resolves.toBe(true);
    dbLimit.mockResolvedValueOnce([]);
    await expect(deps.isRevoked("u-ok")).resolves.toBe(false);

    await deps.touchLastAuth("u1", new Date());
    expect(touchUserLastAuth).toHaveBeenCalledWith("u1", expect.any(Date));
  });
});

describe("extractBearerToken", () => {
  it("提取 Bearer；格式不符/空串返回 null", () => {
    expect(extractBearerToken("Bearer abc")).toBe("abc");
    expect(extractBearerToken("bearer abc")).toBeNull();
    expect(extractBearerToken("Bearer   ")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });
});

describe("createDefaultAppAuthDeps", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("issuer/audience 从 BETTER_AUTH_URL / APP_JWT_AUDIENCE 派生", () => {
    process.env.BETTER_AUTH_URL = "https://cp.example.com/";
    process.env.APP_JWT_AUDIENCE = "https://cp.example.com/app";
    const deps = createDefaultAppAuthDeps();
    expect(deps.issuer).toBe("https://cp.example.com");
    expect(deps.audience).toBe("https://cp.example.com/app");
  });

  it("本地 JWKS bootstrap 可验 EdDSA；RS256 被拒", async () => {
    const { publicKey, privateKey } = await generateKeyPair("EdDSA");
    const publicJwk = await exportJWK(publicKey);
    process.env.BETTER_AUTH_URL = "https://cp.example.com";
    process.env.APP_JWT_AUDIENCE = "https://cp.example.com";
    process.env.AUTH_JWKS_BOOTSTRAP = JSON.stringify({ keys: [{ ...publicJwk, kid: "k1" }] });
    const deps = createDefaultAppAuthDeps();
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
      .setSubject("user-1")
      .setIssuer("https://cp.example.com")
      .setAudience("https://cp.example.com")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    await expect(deps.verifyJwt(token)).resolves.toMatchObject({ payload: { sub: "user-1" } });

    const rsa = await generateKeyPair("RS256");
    const rsToken = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setSubject("user-1")
      .setIssuer("https://cp.example.com")
      .setAudience("https://cp.example.com")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(rsa.privateKey);
    await expect(deps.verifyJwt(rsToken)).rejects.toBeDefined();
  });
});
