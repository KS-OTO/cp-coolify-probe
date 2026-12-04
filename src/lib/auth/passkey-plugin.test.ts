import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("@/components/auth/passkey/passkey-button", () => ({ PasskeyButton: () => null }));
mock.module("@/components/auth/passkey/passkeys", () => ({ Passkeys: () => null }));

const { passkeyPlugin } = await import("./passkey-plugin");

it("passkey UI 插件注册登录按钮与安全设置卡", () => {
  const plugin = passkeyPlugin();
  expect(plugin.id).toBe("passkey");
  expect(plugin.authButtons?.length).toBe(1);
  expect(plugin.securityCards?.length).toBe(1);
});
