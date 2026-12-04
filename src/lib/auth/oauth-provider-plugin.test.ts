import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("@/components/auth/oauth-provider/oauth-consent", () => ({ OAuthConsent: () => null }));
mock.module("@/components/auth/oauth-provider/oauth-select-account", () => ({ OAuthSelectAccount: () => null }));
mock.module("@/components/auth/oauth-provider/oauth-sign-up", () => ({ OAuthSignUp: () => null }));
mock.module("@/components/auth/oauth-provider/authorized-applications", () => ({ AuthorizedApplications: () => null }));
mock.module("@/components/auth/oauth-provider/oauth-clients", () => ({
  UserOAuthClients: () => null,
}));

const mod = await import("./oauth-provider-plugin");
it("OAuth provider UI 插件导出工厂", () => {
  expect(typeof mod.oauthProviderPlugin).toBe("function");
});

it("clientManagement → 注册 oauthClients 设置页签", () => {
  const plugin = mod.oauthProviderPlugin({ clientManagement: true }) as {
    settingsTabs?: Array<{ view?: string }>;
  };
  expect(plugin.settingsTabs?.map((tab) => tab.view)).toContain("oauthClients");
});

it("未启用 clientManagement → 无 oauthClients 页签", () => {
  const plugin = mod.oauthProviderPlugin() as { settingsTabs?: unknown };
  expect(plugin.settingsTabs).toBeUndefined();
});
