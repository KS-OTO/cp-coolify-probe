/**
 * /api-docs 访问守卫测试（issue #9）
 *
 * mock better-auth 会话（沿用 route.test.ts 的 mock.module 范式），
 * 验证三态访问控制：匿名+浏览器 → 307 登录页；匿名+程序化 → 401；
 * 非管理员 → 403；管理员 → 200 Scalar 页面 + no-store。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

const mockResolveCaller = mock(async (): Promise<unknown> => null);
mock.module("@/lib/auth/guards", () => ({
  resolveCaller: mockResolveCaller,
}));

const { GET } = await import("./route");

function request(accept = "text/html"): Request {
  return new Request("https://appcp-cn-dev.api.18bit.cn/api-docs", {
    headers: { accept },
  });
}

beforeEach(() => {
  mockResolveCaller.mockImplementation(async () => null);
});

const normalCaller = { role: "normal-user", banned: false, roleEnabled: true };
const adminCaller = { role: "admin", banned: false, roleEnabled: true };

describe("GET /api-docs（认证守卫）", () => {
  it("匿名 + 浏览器语义：307 重定向到登录页", async () => {
    const res = await GET(request("text/html"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/zh-CN/auth/sign-in");
  });

  it("匿名 + 程序化语义：401 JSON（不陷入重定向循环）", async () => {
    const res = await GET(request("application/json"));
    expect(res.status).toBe(401);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.message).toBe("Unauthorized");
  });

  it("已认证非管理员：403", async () => {
    mockResolveCaller.mockImplementation(async () => normalCaller);
    const res = await GET(request("text/html"));
    expect(res.status).toBe(403);
  });

  it("管理员：307 重定向至插件文档路径（/api/rpc/docs）+ no-store", async () => {
    mockResolveCaller.mockImplementation(async () => adminCaller);
    const res = await GET(request("text/html"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/api/rpc/docs");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
