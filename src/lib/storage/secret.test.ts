/**
 * 存储后端密钥加解密测试：AES-256-GCM + AAD 绑定 + 密钥缺失 fail-fast。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const { decryptStorageSecret, encryptStorageSecret, storageSecretContext } = await import("./secret");

const KEY = Buffer.alloc(32, 7).toString("base64");
const OTHER_KEY = Buffer.alloc(32, 9).toString("base64");

beforeEach(() => {
  process.env.EMAIL_CREDENTIALS_KEY = KEY;
  delete process.env.STORAGE_CREDENTIALS_KEY;
});

afterEach(() => {
  delete process.env.EMAIL_CREDENTIALS_KEY;
  delete process.env.STORAGE_CREDENTIALS_KEY;
});

describe("storage secret", () => {
  it("加密/解密往返（同一 context）", async () => {
    const context = storageSecretContext("b1");
    const payload = await encryptStorageSecret("sk-live-value", context);
    expect(payload.startsWith("v1.")).toBe(true);
    expect(payload).not.toContain("sk-live-value");
    await expect(decryptStorageSecret(payload, context)).resolves.toBe("sk-live-value");
  });

  it("context 不匹配 → 解密失败（密文跨记录搬运无效）", async () => {
    const payload = await encryptStorageSecret("sk-live-value", storageSecretContext("b1"));
    await expect(decryptStorageSecret(payload, storageSecretContext("b2"))).rejects.toThrow();
  });

  it("STORAGE_CREDENTIALS_KEY 优先于 EMAIL_CREDENTIALS_KEY", async () => {
    process.env.STORAGE_CREDENTIALS_KEY = KEY;
    process.env.EMAIL_CREDENTIALS_KEY = OTHER_KEY;
    const context = storageSecretContext("b1");
    const payload = await encryptStorageSecret("value", context);
    process.env.EMAIL_CREDENTIALS_KEY = KEY;
    await expect(decryptStorageSecret(payload, context)).resolves.toBe("value");
  });

  it("密钥缺失/长度不符 → 抛错（绝不降级明文）", async () => {
    delete process.env.EMAIL_CREDENTIALS_KEY;
    await expect(encryptStorageSecret("x", storageSecretContext("b1"))).rejects.toThrow("STORAGE_CREDENTIALS_KEY");
    process.env.EMAIL_CREDENTIALS_KEY = Buffer.alloc(16, 1).toString("base64");
    await expect(encryptStorageSecret("x", storageSecretContext("b1"))).rejects.toThrow("32 bytes");
  });

  it("畸形载荷 → 抛错", async () => {
    await expect(decryptStorageSecret("v0.abc", storageSecretContext("b1"))).rejects.toThrow(
      "Unsupported storage secret payload",
    );
  });
});
