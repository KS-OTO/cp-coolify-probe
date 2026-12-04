/**
 * 请求级会话缓存（React.cache）单元测试
 *
 * 用户故事：作为开发者，我希望同一请求内多次 getSession 只执行一次真实查询
 * （ARCH-1/ARCH-2），布局守卫 / Server Action 鉴权 / 审计记录共享结果。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetSession = mock(async () => ({ user: { id: "u1", name: "张三" } }));
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

const { getCachedSession } = await import("./cached-session");

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue({ user: { id: "u1", name: "张三" } });
});

describe("getCachedSession（React.cache 请求级去重）", () => {
  it("返回会话并委托 auth.api.getSession", async () => {
    const session = await getCachedSession();
    expect(session?.user?.id).toBe("u1");
    expect(mockGetSession).toHaveBeenCalled();
  });

  // 注：React.cache 依赖请求上下文（AsyncLocalStorage），bun 单测无请求 scope，
  // 缓存命中行为由真实请求集成（Playwright 守卫/浏览器验证）与 guards 复用链覆盖。
});
