import { describe, expect, it } from "bun:test";

import { signInFailureAuditInput } from "./sign-in-failure-audit";

function ctx(overrides: { path?: string; returned?: unknown; body?: unknown; headers?: Record<string, string> }) {
  return {
    path: overrides.path ?? "/sign-in/email",
    context: { returned: overrides.returned },
    body: overrides.body,
    request: new Request("http://app.test/api/auth/sign-in/email", {
      method: "POST",
      headers: overrides.headers ?? { "x-forwarded-for": "203.0.113.9", "user-agent": "ua" },
    }),
  };
}

describe("signInFailureAuditInput（登录失败审计载荷）", () => {
  it("非 /sign-in 路径 → null", () => {
    expect(signInFailureAuditInput(ctx({ path: "/sign-up/email" }))).toBeNull();
  });

  it("成功响应（含 token/url）→ null（成功由 session.create.after 记录）", () => {
    expect(signInFailureAuditInput(ctx({ returned: { token: "t" } }))).toBeNull();
    expect(signInFailureAuditInput(ctx({ returned: { url: "/x" } }))).toBeNull();
  });

  it("失败响应 → 错误码/原因/邮箱/IP/UA/requestId", () => {
    const row = signInFailureAuditInput(
      ctx({
        returned: { message: "Invalid email or password" },
        body: { email: "u@example.com" },
      }),
    );
    expect(row).toMatchObject({
      email: "u@example.com",
      result: "error",
      failReason: "Invalid email or password",
      ip: "203.0.113.9",
      userAgent: "ua",
    });
    expect(row?.requestId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("failReason 截断 200 字符；缺 headers 不抛错", () => {
    const row = signInFailureAuditInput({
      path: "/sign-in/email",
      context: { returned: { message: "x".repeat(500) } },
      body: {},
    });
    expect(row?.failReason?.length).toBe(200);
    expect(row?.ip).toBeUndefined();
    expect(row?.email).toBeUndefined();
  });
});
