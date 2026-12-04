import { describe, expect, it } from "bun:test";

/**
 * oauth_login_attempts 表 schema 导出契约（v2.2 迁移 0012 配套）。
 *
 * 列定义与迁移一致性由 db/schema/oauth-providers.test 模式同类测试覆盖。
 */
describe("oauth-login-attempts schema 导出", () => {
  it("导出表定义与行类型", async () => {
    const mod = await import("./oauth-login-attempts");
    expect(mod.oauthLoginAttempts).toBeDefined();
  });
});
