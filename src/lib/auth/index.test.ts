/**
 * 用户故事：作为系统，我需要动态加载 OAuth 提供方配置，
 * 以便登录页展示的第三方登录方式可由后台配置（唯一来源：DB）。
 *
 * @remarks
 * loadOAuthProviders 实现在 config.ts（纯逻辑模块）；index.ts 仅做装配。
 * 本文件不 import index.ts（共享进程下模块求值受 mock 注册表时序影响），
 * 直接测试 config.ts 的 loadOAuthProviders。
 */
import { describe, it, expect, mock } from "bun:test";

// ============================================================
// Mock 外部依赖
// ============================================================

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
  withCurrentAuthTransaction: mock((_tx: unknown, operation: () => Promise<unknown>) => operation()),
}));

// Mock drizzleAdapter
mock.module("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: mock((_db: unknown, _options: Record<string, unknown>) => ({ adapter: "drizzle" })),
}));

// Mock 插件（工厂形状必须与其他测试文件一致，避免 mock 覆盖触发重求值）
mock.module("better-auth/plugins", () => ({
  createAccessControl: (s: Record<string, readonly string[]>) => ({
    statements: s,
    newRole: (r: Record<string, readonly string[]>) => ({ statements: r, authorize: () => ({ success: true }) }),
  }),
  haveIBeenPwned: () => ({ plugin: "haveIBeenPwned" }),
  genericOAuth: mock((_config: Record<string, unknown>) => ({ plugin: "genericOAuth" })),
  lastLoginMethod: mock((_config: Record<string, unknown>) => ({ plugin: "lastLoginMethod" })),
  jwt: mock(() => ({ plugin: "jwt" })),
  resolveSigningKey: mock(async () => ({ key: "test" })),
  signJWT: mock(async () => "signed.jwt.token"),
  toExpJWT: mock(async () => "signed.jwt.token"),
}));
mock.module("better-auth/plugins/admin", () => ({
  admin: mock((_config: Record<string, unknown>) => ({ plugin: "admin" })),
}));
mock.module("better-auth/plugins/generic-oauth", () => ({
  genericOAuth: mock((_config: Record<string, unknown>) => ({ plugin: "genericOAuth" })),
}));
mock.module("better-auth/next-js", () => ({
  nextCookies: mock(() => ({ plugin: "nextCookies" })),
}));

// ============================================================
// 测试
// ============================================================

const mockDbProvider = {
  providerId: "google",
  clientId: "id",
  clientSecret: "secret",
  type: "oidc" as const,
  discoveryUrl: "https://accounts.google.com/.well-known/openid-configuration",
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  scopes: ["openid", "profile", "email"],
  pkce: true,
};

describe("loadOAuthProviders (src/lib/auth/config.ts)", () => {
  it("DB 有提供方时优先返回 DB 数据", async () => {
    const { loadOAuthProviders } = await import("./config");

    const result = await loadOAuthProviders(async () => [mockDbProvider]);
    expect(result).toHaveLength(1);
    expect(result[0]?.providerId).toBe("google");
  });

  it("DB 为空时返回空数组（唯一来源 = DB）", async () => {
    const { loadOAuthProviders } = await import("./config");
    await expect(loadOAuthProviders(async () => [])).resolves.toEqual([]);
  });

  it("DB 抛错时原样抛出（不静默降级为匿名提供方）", async () => {
    const { loadOAuthProviders } = await import("./config");
    await expect(
      loadOAuthProviders(async () => {
        throw new Error("db down");
      }),
    ).rejects.toThrow("db down");
  });
});
