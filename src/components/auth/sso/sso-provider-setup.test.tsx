import { expect, it } from "bun:test";

import { SsoProviderSetup } from "./sso-provider-setup";

/**
 * `SsoProviderSetup` 组件契约（OIDC / SAML provider 注册表单）。
 *
 * 注册端点行为由 `useRegisterSsoProvider` 覆盖；此处守卫模块可解析与导出面。
 */
it("sso-provider-setup 组件可加载并导出 SsoProviderSetup", () => {
  expect(typeof SsoProviderSetup).toBe("function");
});
