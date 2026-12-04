/**
 * API 文档访问守卫单元测试（issue #9）。
 *
 * 直接测守卫模块的三态决策与响应语义（route 测试再叠加端点级验证）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

interface MockCaller {
  role: string;
  banned: boolean;
  roleEnabled: boolean;
}

const mockResolveCaller = mock(async (): Promise<MockCaller | null> => null);
mock.module("@/lib/auth/guards", () => ({
  resolveCaller: mockResolveCaller,
}));

const { resolveApiDocsAccess } = await import("./access");

function request(accept?: string): Request {
  return new Request("https://x/api-docs", {
    headers: accept ? { accept } : {},
  });
}

beforeEach(() => {
  mockResolveCaller.mockResolvedValue(null);
});

describe("resolveApiDocsAccess", () => {
  it("管理员会话 → 放行（null）", async () => {
    mockResolveCaller.mockResolvedValue({ role: "admin", banned: false, roleEnabled: true });
    expect(await resolveApiDocsAccess(request("text/html"))).toBeNull();
  });

  it("匿名 + 浏览器 → 307 登录页（相对路径，规避反代回环）", async () => {
    const res = await resolveApiDocsAccess(request("text/html"));
    expect(res?.status).toBe(307);
    expect(res?.headers.get("location")).toBe("/zh-CN/auth/sign-in");
  });

  it("匿名 + 无 Accept → 401", async () => {
    const res = await resolveApiDocsAccess(request());
    expect(res?.status).toBe(401);
  });

  it("普通用户（任意语义）→ 403", async () => {
    mockResolveCaller.mockResolvedValue({ role: "normal-user", banned: false, roleEnabled: true });
    const html = await resolveApiDocsAccess(request("text/html"));
    const json = await resolveApiDocsAccess(request("application/json"));
    expect(html?.status).toBe(403);
    expect(json?.status).toBe(403);
  });

  it("管理员被 banned / 角色被禁用 → 403（DB 实时值）", async () => {
    mockResolveCaller.mockResolvedValue({ role: "admin", banned: true, roleEnabled: true });
    expect((await resolveApiDocsAccess(request()))?.status).toBe(403);
    mockResolveCaller.mockResolvedValue({ role: "admin", banned: false, roleEnabled: false });
    expect((await resolveApiDocsAccess(request()))?.status).toBe(403);
  });

  it("阻断响应均 no-store", async () => {
    for (const res of [await resolveApiDocsAccess(request("text/html")), await resolveApiDocsAccess(request())]) {
      expect(res?.headers.get("cache-control")).toContain("no-store");
    }
  });
});
