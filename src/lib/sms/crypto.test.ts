/**
 * 短信通道密钥加解密测试（AES-256-GCM + AAD 绑定）。
 *
 * 覆盖：往返一致、AAD 跨记录搬运失败、载荷格式非法、密钥未配置/长度错误、
 * `SMS_CREDENTIALS_KEY` 优先于 `EMAIL_CREDENTIALS_KEY`。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const { decryptSmsSecret, encryptSmsSecret, smsSecretContext } = await import("./crypto");

/** 32 字节 base64 测试密钥（运行时构造，避免静态密钥字面量） */
const KEY_A = Buffer.alloc(32, 11).toString("base64");
const KEY_B = Buffer.alloc(32, 29).toString("base64");

beforeEach(() => {
  process.env.EMAIL_CREDENTIALS_KEY = KEY_A;
  delete process.env.SMS_CREDENTIALS_KEY;
});

describe("encryptSmsSecret / decryptSmsSecret", () => {
  it("往返一致", async () => {
    const context = smsSecretContext("provider-1");
    const payload = await encryptSmsSecret("super-secret-value", context);
    expect(payload.startsWith("v1.")).toBe(true);
    expect(payload).not.toContain("super-secret-value");
    await expect(decryptSmsSecret(payload, context)).resolves.toBe("super-secret-value");
  });

  it("同明文两次加密产生不同密文（随机 IV）", async () => {
    const context = smsSecretContext("provider-1");
    const first = await encryptSmsSecret("value", context);
    const second = await encryptSmsSecret("value", context);
    expect(first).not.toBe(second);
  });

  it("AAD 不匹配（跨记录搬运）解密失败", async () => {
    const payload = await encryptSmsSecret("value", smsSecretContext("provider-1"));
    await expect(decryptSmsSecret(payload, smsSecretContext("provider-2"))).rejects.toThrow();
  });

  it("载荷格式非法直接拒绝", async () => {
    await expect(decryptSmsSecret("plain", "ctx")).rejects.toThrow("Unsupported sms secret payload");
    await expect(decryptSmsSecret("v2.a.b", "ctx")).rejects.toThrow("Unsupported sms secret payload");
    await expect(decryptSmsSecret("v1.onlyiv", "ctx")).rejects.toThrow("Unsupported sms secret payload");
  });

  it("SMS_CREDENTIALS_KEY 优先于 EMAIL_CREDENTIALS_KEY", async () => {
    const context = smsSecretContext("provider-1");
    process.env.SMS_CREDENTIALS_KEY = KEY_B;
    const payload = await encryptSmsSecret("value", context);
    // 去掉 SMS 专用密钥后回退邮件密钥 → 密钥不同 → 解密失败
    delete process.env.SMS_CREDENTIALS_KEY;
    await expect(decryptSmsSecret(payload, context)).rejects.toThrow();
    // 恢复专用密钥后可解密
    process.env.SMS_CREDENTIALS_KEY = KEY_B;
    await expect(decryptSmsSecret(payload, context)).resolves.toBe("value");
  });

  it("密钥缺失或长度不符时抛错（不降级明文）", async () => {
    delete process.env.EMAIL_CREDENTIALS_KEY;
    await expect(encryptSmsSecret("value", "ctx")).rejects.toThrow("SMS_CREDENTIALS_KEY is not set");
    process.env.EMAIL_CREDENTIALS_KEY = Buffer.alloc(16, 1).toString("base64");
    await expect(encryptSmsSecret("value", "ctx")).rejects.toThrow("SMS_CREDENTIALS_KEY must decode to 32 bytes");
  });
});
