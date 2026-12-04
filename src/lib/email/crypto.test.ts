import { beforeEach, describe, expect, it } from "bun:test";

import { decryptEmailSecret, encryptEmailSecret } from "./crypto";

beforeEach(() => {
  process.env.EMAIL_CREDENTIALS_KEY = Buffer.alloc(32, 7).toString("base64");
});

describe("email credential encryption", () => {
  it("使用记录上下文作为 AES-GCM AAD", async () => {
    const first = await encryptEmailSecret("smtp-password", "email-provider:p1:password");
    const second = await encryptEmailSecret("smtp-password", "email-provider:p1:password");

    expect(first).toStartWith("v2.");
    expect(second).not.toBe(first);
    expect(await decryptEmailSecret(first, "email-provider:p1:password")).toBe("smtp-password");
    expect(decryptEmailSecret(first, "email-provider:p2:password")).rejects.toThrow();
  });

  it("兼容解密既有 v1 密文以便在线迁移", async () => {
    const legacy = await encryptEmailSecret("smtp-password");
    expect(legacy).toStartWith("v1.");
    expect(await decryptEmailSecret(legacy, "email-provider:p1:password")).toBe("smtp-password");
  });

  it("拒绝缺失或长度错误的主密钥", async () => {
    delete process.env.EMAIL_CREDENTIALS_KEY;
    expect(encryptEmailSecret("secret")).rejects.toThrow("EMAIL_CREDENTIALS_KEY");

    process.env.EMAIL_CREDENTIALS_KEY = Buffer.alloc(16).toString("base64");
    expect(encryptEmailSecret("secret")).rejects.toThrow("32 bytes");
  });
});
