import { exportJWK, generateKeyPair, SignJWT } from "jose";

/**
 * App 鉴权 JWKS 轮换单测（独立文件隔离模块级 JWKS 缓存）：
 * 未知 kid 强制刷新、刷新失败继续用旧键（stale-if-error）。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { createDefaultAppAuthDeps } from "./app-auth";

const BASE = "https://cp.example.com";
const originalEnv = { ...process.env };
const fetchMock = mock(async () => new Response("{}", { status: 500 }));

globalThis.fetch = fetchMock as unknown as typeof fetch;

function sign(key: CryptoKey, kid: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "EdDSA", kid })
    .setSubject("user-1")
    .setIssuer(BASE)
    .setAudience(BASE)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
}

function jwksResponse(jwk: Record<string, unknown>, kid: string): Response {
  return new Response(JSON.stringify({ keys: [{ ...jwk, kid }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  process.env = { ...originalEnv };
  fetchMock.mockClear();
});

describe("createDefaultAppAuthDeps JWKS 轮换", () => {
  it("未知 kid → 强制刷新一次；刷新失败继续用旧键（stale-if-error）", async () => {
    process.env.BETTER_AUTH_URL = BASE;
    process.env.APP_JWT_AUDIENCE = BASE;
    delete process.env.AUTH_JWKS_BOOTSTRAP;
    const first = await generateKeyPair("EdDSA");
    const rotated = await generateKeyPair("EdDSA");
    const firstJwk = await exportJWK(first.publicKey);
    const rotatedJwk = await exportJWK(rotated.publicKey);
    fetchMock.mockResolvedValueOnce(jwksResponse(firstJwk, "k1"));

    const deps = createDefaultAppAuthDeps();
    await deps.verifyJwt(await sign(first.privateKey, "k1"));

    const realNow = Date.now;
    Date.now = () => realNow() + 20_000;
    try {
      fetchMock.mockResolvedValueOnce(jwksResponse(rotatedJwk, "k2"));
      await expect(deps.verifyJwt(await sign(rotated.privateKey, "k2"))).resolves.toMatchObject({
        payload: { sub: "user-1" },
      });

      Date.now = () => realNow() + 40_000;
      fetchMock.mockRejectedValueOnce(new Error("network down"));
      await expect(deps.verifyJwt(await sign(rotated.privateKey, "k2"))).resolves.toMatchObject({
        payload: { sub: "user-1" },
      });
    } finally {
      Date.now = realNow;
    }
  });
});
