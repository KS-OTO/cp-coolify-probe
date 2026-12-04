import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const resolve4 = mock(async (_host: string): Promise<string[]> => []);
const resolve6 = mock(async (_host: string): Promise<string[]> => []);
mock.module("node:dns/promises", () => ({ resolve4, resolve6 }));

const { assertPublicSmtpHost, assertSafeEmailHeader, hmacRecipient } = await import("./security");

describe("email security", () => {
  it("拒绝 CRLF 邮件头注入", () => {
    expect(() => assertSafeEmailHeader("正常主题\r\nBcc: attacker@example.com")).toThrow();
    expect(assertSafeEmailHeader("正常主题")).toBe("正常主题");
  });

  it("拒绝 IPv4 与 IPv6 非公网地址", async () => {
    delete process.env.E2E_ALLOW_PRIVATE_SMTP;
    for (const address of [
      "0.0.0.1",
      "10.0.0.8",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.0.0.1",
      "192.0.2.1",
      "192.168.0.1",
      "198.18.0.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "240.0.0.1",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "64:ff9b::7f00:1",
      "2001:db8::1",
      "2002:7f00:1::",
      "fc00::1",
      "fe80::1",
      "ff02::1",
    ]) {
      await expect(assertPublicSmtpHost(address)).rejects.toThrow();
    }
    await expect(assertPublicSmtpHost("localhost")).rejects.toThrow();
  });

  it("并行解析 A/AAAA 并在全部失败时保留诊断", async () => {
    resolve4.mockRejectedValueOnce(new Error("A failed"));
    resolve6.mockRejectedValueOnce(new Error("AAAA failed"));

    try {
      await assertPublicSmtpHost("smtp.example.com");
      throw new Error("Expected DNS failure");
    } catch (error) {
      expect(error).toHaveProperty("cause");
      expect((error as Error & { cause: AggregateError }).cause.errors).toHaveLength(2);
    }
    expect(resolve4).toHaveBeenCalledWith("smtp.example.com");
    expect(resolve6).toHaveBeenCalledWith("smtp.example.com");
  });

  it("recipient HMAC 稳定且不泄露明文", async () => {
    const first = await hmacRecipient("User@Example.com", "secret");
    const second = await hmacRecipient(" user@example.com ", "secret");
    expect(first).toBe(second);
    expect(first).not.toContain("user@example.com");
    expect(first).toHaveLength(64);
  });
});

describe("E2E_ALLOW_PRIVATE_SMTP 逃生门（仅回环）", () => {
  it("显式开关下允许 127.0.0.1 / localhost（Mailpit）", async () => {
    process.env.E2E_ALLOW_PRIVATE_SMTP = "1";
    try {
      await expect(assertPublicSmtpHost("127.0.0.1")).resolves.toEqual(["127.0.0.1"]);
      await expect(assertPublicSmtpHost("localhost")).resolves.toEqual(["127.0.0.1"]);
    } finally {
      delete process.env.E2E_ALLOW_PRIVATE_SMTP;
    }
  });

  it("开关下仍拒绝其他私网地址（10.x / 192.168.x）", async () => {
    process.env.E2E_ALLOW_PRIVATE_SMTP = "1";
    try {
      await expect(assertPublicSmtpHost("10.1.2.3")).rejects.toThrow(/public/);
      await expect(assertPublicSmtpHost("192.168.1.10")).rejects.toThrow(/public/);
    } finally {
      delete process.env.E2E_ALLOW_PRIVATE_SMTP;
    }
  });
});
