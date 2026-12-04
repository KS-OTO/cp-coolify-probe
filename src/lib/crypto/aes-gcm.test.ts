import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { decryptAesGcmSecret, encryptAesGcmSecret } from "./aes-gcm";

const KEY_ENV = "TEST_AES_GCM_KEY";
const KEY = Buffer.alloc(32, 7).toString("base64");

const CONFIG = {
  keyEnvNames: [KEY_ENV],
  aadVersion: "v2",
  legacyVersion: "v1",
  label: "test secret",
} as const;

const REQUIRED_CONFIG = {
  ...CONFIG,
  contextRequired: true,
} as const;

beforeEach(() => {
  process.env[KEY_ENV] = KEY;
});

afterEach(() => {
  delete process.env[KEY_ENV];
});

describe("AES-GCM 凭据公共实现", () => {
  it("AAD 往返：v2 密文绑定 context，错误 context 解密失败", async () => {
    const payload = await encryptAesGcmSecret("secret", "ctx", CONFIG);
    expect(payload.startsWith("v2.")).toBe(true);
    await expect(decryptAesGcmSecret(payload, "ctx", CONFIG)).resolves.toBe("secret");
    await expect(decryptAesGcmSecret(payload, "other", CONFIG)).rejects.toThrow();
  });

  it("无 context 使用 legacy 版本并兼容解密", async () => {
    const payload = await encryptAesGcmSecret("legacy", undefined, CONFIG);
    expect(payload.startsWith("v1.")).toBe(true);
    await expect(decryptAesGcmSecret(payload, undefined, CONFIG)).resolves.toBe("legacy");
  });

  it("contextRequired 时缺 context / 密文版本非法 / 缺密钥均拒绝", async () => {
    await expect(encryptAesGcmSecret("x", undefined, REQUIRED_CONFIG)).rejects.toThrow();
    await expect(decryptAesGcmSecret("v9.a.b", "ctx", REQUIRED_CONFIG)).rejects.toThrow();
    delete process.env[KEY_ENV];
    await expect(encryptAesGcmSecret("x", "ctx", CONFIG)).rejects.toThrow(/is not set/);
    process.env[KEY_ENV] = Buffer.alloc(16, 1).toString("base64");
    await expect(encryptAesGcmSecret("x", "ctx", CONFIG)).rejects.toThrow(/32 bytes/);
  });

  it("v2 密文缺少 context 时拒绝解密", async () => {
    const payload = await encryptAesGcmSecret("secret", "ctx", CONFIG);
    await expect(decryptAesGcmSecret(payload, undefined, CONFIG)).rejects.toThrow();
  });
});
