import { generateKeyPairSync } from "node:crypto";

import { afterEach, describe, expect, it, mock } from "bun:test";

import {
  buildEnvAppleSocialProvider,
  buildEnvQQOAuthConfigs,
  createAppleClientSecret,
  getEnvSocialProviderIds,
} from "./env-social-providers";

const ENV_KEYS = [
  "QQ_CLIENT_ID",
  "QQ_CLIENT_SECRET",
  "APPLE_CLIENT_ID",
  "APPLE_CLIENT_SECRET",
  "APPLE_TEAM_ID",
  "APPLE_KEY_ID",
  "APPLE_PRIVATE_KEY",
] as const;

const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

/** 清空并恢复 QQ/Apple 环境变量（测试隔离） */
function resetEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
}

afterEach(() => {
  resetEnv();
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value !== undefined) process.env[key] = value;
  }
});

describe("env social providers", () => {
  it("未配置环境变量 → 零注册（不暴露半可用按钮）", () => {
    resetEnv();
    expect(buildEnvQQOAuthConfigs()).toEqual([]);
    expect(buildEnvAppleSocialProvider()).toEqual({});
    expect(getEnvSocialProviderIds()).toEqual([]);
  });

  it("QQ 同时配置 id+secret 才注册（PKCE 关闭、自定义 getUserInfo）", () => {
    resetEnv();
    process.env.QQ_CLIENT_ID = "qq-id";
    expect(buildEnvQQOAuthConfigs()).toEqual([]);
    process.env.QQ_CLIENT_SECRET = "qq-secret";
    const configs = buildEnvQQOAuthConfigs();
    expect(configs).toHaveLength(1);
    expect(configs[0]?.providerId).toBe("qq");
    expect(configs[0]?.pkce).toBe(false);
    expect(typeof configs[0]?.getUserInfo).toBe("function");
    expect(getEnvSocialProviderIds()).toContain("qq");
  });

  it("Apple 直接提供 clientSecret → 注册内建 socialProviders.apple", () => {
    resetEnv();
    process.env.APPLE_CLIENT_ID = "com.example.web";
    process.env.APPLE_CLIENT_SECRET = "apple-secret";
    const providers = buildEnvAppleSocialProvider();
    expect(providers.apple?.clientId).toBe("com.example.web");
    expect(providers.apple?.clientSecret).toBe("apple-secret");
    expect(getEnvSocialProviderIds()).toContain("apple");
  });

  it("createAppleClientSecret 生成三段式 ES256 JWT", () => {
    const { privateKey } = generateTestKey();
    const jwt = createAppleClientSecret({
      clientId: "com.example.web",
      teamId: "TEAM123",
      keyId: "KEY123",
      privateKey,
    });
    const [header, payload, signature] = jwt.split(".");
    expect(header && payload && signature).toBeTruthy();
    const decodedHeader = JSON.parse(Buffer.from(header ?? "", "base64url").toString()) as {
      alg: string;
      kid: string;
    };
    const decodedPayload = JSON.parse(Buffer.from(payload ?? "", "base64url").toString()) as {
      iss: string;
      sub: string;
      aud: string;
    };
    expect(decodedHeader).toEqual({ alg: "ES256", kid: "KEY123" });
    expect(decodedPayload.iss).toBe("TEAM123");
    expect(decodedPayload.sub).toBe("com.example.web");
    expect(decodedPayload.aud).toBe("https://appleid.apple.com");
  });

  it("Apple 提供 team/key/privateKey 时现场签发 clientSecret", () => {
    resetEnv();
    const { privateKey } = generateTestKey();
    process.env.APPLE_CLIENT_ID = "com.example.web";
    process.env.APPLE_TEAM_ID = "TEAM123";
    process.env.APPLE_KEY_ID = "KEY123";
    process.env.APPLE_PRIVATE_KEY = privateKey.replace(/\n/g, "\\n");
    const providers = buildEnvAppleSocialProvider();
    expect(providers.apple?.clientId).toBe("com.example.web");
    expect(typeof providers.apple?.clientSecret).toBe("string");
    expect(providers.apple?.clientSecret?.split(".")).toHaveLength(3);
  });

  it("Apple 只有 clientId 无密钥材料 → 不注册", () => {
    resetEnv();
    process.env.APPLE_CLIENT_ID = "com.example.web";
    expect(buildEnvAppleSocialProvider()).toEqual({});
  });

  it("QQ getUserInfo 成功映射昵称/头像", async () => {
    resetEnv();
    process.env.QQ_CLIENT_ID = "qq-id";
    process.env.QQ_CLIENT_SECRET = "qq-secret";
    const config = buildEnvQQOAuthConfigs()[0];
    const fetchMock = mock(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/oauth2.0/me")) {
        return new Response(JSON.stringify({ openid: "openid-1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ret: 0, nickname: "Alice", figureurl_qq_2: "https://avatar" }), {
        status: 200,
      });
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const info = await config?.getUserInfo?.({ accessToken: "token" });
      expect(info).toEqual({
        id: "openid-1",
        name: "Alice",
        image: "https://avatar",
        email: null,
        emailVerified: false,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("QQ getUserInfo 无 accessToken / me 失败 / userinfo ret!=0 → null", async () => {
    resetEnv();
    process.env.QQ_CLIENT_ID = "qq-id";
    process.env.QQ_CLIENT_SECRET = "qq-secret";
    const config = buildEnvQQOAuthConfigs()[0];
    expect(await config?.getUserInfo?.({})).toBeNull();

    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = mock(async () => new Response("", { status: 500 })) as unknown as typeof fetch;
      expect(await config?.getUserInfo?.({ accessToken: "token" })).toBeNull();

      globalThis.fetch = mock(async (input: string | URL | Request) =>
        String(input).includes("/oauth2.0/me")
          ? new Response(JSON.stringify({ error_description: "bad" }), { status: 200 })
          : new Response(JSON.stringify({ ret: 1 }), { status: 200 }),
      ) as unknown as typeof fetch;
      expect(await config?.getUserInfo?.({ accessToken: "token" })).toBeNull();

      globalThis.fetch = mock(async (input: string | URL | Request) =>
        String(input).includes("/oauth2.0/me")
          ? new Response(JSON.stringify({ openid: "openid-1" }), { status: 200 })
          : new Response(JSON.stringify({ ret: 1, msg: "denied" }), { status: 200 }),
      ) as unknown as typeof fetch;
      expect(await config?.getUserInfo?.({ accessToken: "token" })).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/** 生成一次性 P-256 测试密钥（仅内存，不落盘） */
function generateTestKey(): { privateKey: string } {
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  return { privateKey };
}
