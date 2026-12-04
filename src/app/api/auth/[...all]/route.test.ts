/**
 * 用户故事：作为系统，我需要通过 better-auth 的 `toNextJsHandler` 暴露所有认证 API 端点，
 * 以便前端通过 /api/auth/** 路径调用登录/注册/登出/Session 管理等接口。
 */
import { describe, it, expect, mock } from "bun:test";

// Mock server-only
mock.module("server-only", () => ({}));

// Mock @/db/schema
mock.module("@/db/schema", () => ({
  users: { name: "users" },
  accounts: { name: "accounts" },
  sessions: { name: "sessions" },
  verifications: { name: "verifications" },
}));

// Mock @/db
mock.module("@/db", () => ({
  db: { query: mock(), select: mock(), insert: mock(), update: mock(), delete: mock() },
}));

// Mock @/lib/auth（route.ts 只关心 toNextJsHandler 转发；不真实加载该模块，
// 避免共享进程下与 index.test.ts 的模块求值产生 TDZ 冲突）
const authFixture = {
  api: { getSession: mock() },
  handler: mock(),
};
mock.module("@/lib/auth", () => ({
  auth: authFixture,
  // 路由按请求动态解析实例（配置热重建）；mock 与静态导出返回同一 fixture
  getAuth: async () => authFixture,
}));

// Mock drizzleAdapter
mock.module("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: mock((_db: unknown, _options: Record<string, unknown>) => ({ adapter: "drizzle" })),
}));

// Mock better-auth 核心（真实模块在此求值，auth 为 mock 实例）
const mockAuth = {
  api: { getSession: mock() },
  handler: mock(),
};
mock.module("better-auth", () => ({
  betterAuth: mock(() => mockAuth),
}));

// Mock 插件（工厂形状必须与 config.test.ts / index.test.ts 一致，
// 避免共享进程下 mock 覆盖触发模块重评估时序问题）
mock.module("better-auth/plugins", () => ({
  genericOAuth: mock(() => ({ plugin: "genericOAuth" })),
  lastLoginMethod: mock(() => ({ plugin: "lastLoginMethod" })),
}));
mock.module("better-auth/plugins/admin", () => ({
  admin: mock(() => ({ plugin: "admin" })),
}));
mock.module("better-auth/plugins/generic-oauth", () => ({
  genericOAuth: mock(() => ({ plugin: "genericOAuth" })),
}));
mock.module("better-auth/next-js", () => ({
  nextCookies: mock(() => ({ plugin: "nextCookies" })),
  toNextJsHandler: mock((_auth: unknown) => ({
    GET: mock(async () => new Response("ok")),
    POST: mock(async () => new Response("ok")),
  })),
}));

describe("Auth API 路由 (src/app/api/auth/[...all]/route.ts)", () => {
  it("应导出 GET 和 POST 方法", async () => {
    const mod = await import("./route");
    expect(mod.GET).toBeDefined();
    expect(mod.POST).toBeDefined();
  });

  it("GET 方法应可被调用", async () => {
    const mod = await import("./route");
    expect(typeof mod.GET).toBe("function");
  });

  it("GET 透传 better-auth 处理器并强制 no-store（防 EdgeOne 缓存跨用户数据）", async () => {
    const mod = await import("./route");
    const request = new Request("https://app.test/api/auth/session");
    const response = await mod.GET(request as never);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("vary")?.toLowerCase()).toContain("cookie");
  });

  it("POST 透传并强制 no-store", async () => {
    const mod = await import("./route");
    const request = new Request("https://app.test/api/auth/sign-in/email", { method: "POST" });
    const response = await mod.POST(request as never);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("POST 方法应可被调用", async () => {
    const mod = await import("./route");
    expect(typeof mod.POST).toBe("function");
  });
});
