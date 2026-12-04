/**
 * HMAC 与常数时间比较测试。
 */
import { describe, expect, it } from "bun:test";

import { constantTimeEqual, hmacBase64Url, hmacHex, inviteCodeHmac, ipBucketHmac } from "./hmac";

describe("邀请码 HMAC", () => {
  it("绑 inviteId：同码不同邀请 → 不同摘要", () => {
    const a = inviteCodeHmac("pepper-0123456789abcdef0123456789", "123456", "inv_A");
    const b = inviteCodeHmac("pepper-0123456789abcdef0123456789", "123456", "inv_B");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("同输入稳定（幂等键派生的前提）", () => {
    const first = inviteCodeHmac("pepper-0123456789abcdef0123456789", "123456", "inv_A");
    const second = inviteCodeHmac("pepper-0123456789abcdef0123456789", "123456", "inv_A");
    expect(first).toBe(second);
  });
});

describe("IP 分桶", () => {
  it("随盐轮换：同一 IP 不同盐 → 不同桶", () => {
    expect(ipBucketHmac("salt-day-1", "203.0.113.7")).not.toBe(ipBucketHmac("salt-day-2", "203.0.113.7"));
  });

  it("不含明文 IP（摘要长度固定 64 hex）", () => {
    const digest = ipBucketHmac("salt-day-1", "203.0.113.7");
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest.includes("203.0.113.7")).toBe(false);
  });
});

describe("常数时间比较", () => {
  it("等值 true；长度不同或内容不同 false", () => {
    const digest = hmacHex("secret-0123456789abcdef0123456789", "x");
    expect(constantTimeEqual(digest, digest)).toBe(true);
    expect(constantTimeEqual(digest, digest.slice(0, -1))).toBe(false);
    expect(constantTimeEqual(digest, `${digest}0`)).toBe(false);
  });
});

describe("base64url 摘要", () => {
  it("无填充且只含 url 安全字符，与 hex 摘要同源", () => {
    const digest = hmacBase64Url("pepper-0123456789abcdef0123456789", "123456|inv_A");
    expect(digest).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(digest.includes("=")).toBe(false);
    expect(Buffer.from(digest, "base64url").toString("hex")).toBe(
      hmacHex("pepper-0123456789abcdef0123456789", "123456|inv_A"),
    );
  });
});
