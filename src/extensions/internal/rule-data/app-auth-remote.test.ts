import { generateKeyPair, SignJWT } from "jose";

/**
 * App 鉴权远程 JWKS 单测（独立文件以隔离模块级 JWKS 缓存）：
 * 拉取 `/api/auth/jwks` 失败且无缓存时 fail-closed。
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

afterEach(() => {
  process.env = { ...originalEnv };
  fetchMock.mockClear();
});

describe("createDefaultAppAuthDeps 远程 JWKS", () => {
  it("拉取失败且无缓存 → UNAUTHORIZED（fail-closed）", async () => {
    process.env.BETTER_AUTH_URL = BASE;
    process.env.APP_JWT_AUDIENCE = BASE;
    delete process.env.AUTH_JWKS_BOOTSTRAP;
    const { privateKey } = await generateKeyPair("EdDSA");
    fetchMock.mockRejectedValueOnce(new Error("network down"));

    const deps = createDefaultAppAuthDeps();
    await expect(deps.verifyJwt(await sign(privateKey, "k1"))).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
