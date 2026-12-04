import { describe, expect, it } from "bun:test";

/**
 * OAuth 角色签名/验签（oauth-signer）导出契约。
 *
 * 最小存在性验证；签名/验签行为由 oauth-login.test 与 OAuth 集成覆盖。
 */
describe("oauth-signer 导出", () => {
  it("导出签名与验签函数", async () => {
    const mod = await import("./oauth-signer");
    expect(typeof mod.signOAuthRoles).toBe("function");
    expect(typeof mod.verifyOAuthRoles).toBe("function");
  });
});
