import { describe, expect, it } from "bun:test";

import { buildAdditionalFields } from "./additional-fields";
import auth, { cliAdapterSchema, cliAuthOptions } from "./cli";

/**
 * src/lib/auth/cli.ts 导出契约（官方 @better-auth/cli 的 default-export 形状）。
 * 本文件 import 即执行同步构造——测试断言构造成功本身。
 */
describe("better-auth CLI 入口模块", () => {
  it("default export 为 betterAuth 实例（CLI 以 auth.$context/options 加载）", () => {
    expect(auth).toBeDefined();
    expect(typeof auth.api.getSession).toBe("function");
    expect(typeof auth.handler).toBe("function");
  });

  it("adapter schema map 覆盖全部官方模型（user/account/session/verification + 组织三表 + twoFactor + apikey 小写键）", () => {
    expect(Object.keys(cliAdapterSchema).toSorted()).toEqual([
      "account",
      "apikey",
      "deviceCode",
      "invitation",
      "jwks",
      "member",
      "oauthAccessToken",
      "oauthClient",
      "oauthClientAssertion",
      "oauthClientResource",
      "oauthConsent",
      "oauthRefreshToken",
      "oauthResource",
      "organization",
      "organizationRole",
      "passkey",
      "session",
      "ssoProvider",
      "team",
      "teamMember",
      "twoFactor",
      "user",
      "verification",
    ]);
  });

  it("options 与运行时同源件：additionalFields 来自 buildAdditionalFields，plugins 来自 buildAuthPlugins（含 organization）", () => {
    expect(cliAuthOptions.user.additionalFields).toEqual(buildAdditionalFields());
    const pluginIds = (cliAuthOptions.plugins ?? []).map((plugin) => plugin.id);
    // 与 buildAuthPlugins 实际 id 对齐（magicLink/genericOAuth 无 emailOutbox/oauthProviders
    // 时不注册——两者均不声明 schema 表，不影响 generate 形状）
    for (const required of ["admin", "api-key", "two-factor", "multi-session", "organization"]) {
      expect(pluginIds, `插件 ${required} 缺失 → CLI 生成的 schema 与运行时漂移`).toContain(required);
    }
  });

  it("env 缺省可构造：secret 走 ≥32 字符占位（better-auth 构造即校验长度）", () => {
    expect(cliAuthOptions.secret.length).toBeGreaterThanOrEqual(32);
  });
});
