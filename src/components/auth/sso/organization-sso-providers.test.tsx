import { expect, it } from "bun:test";

import { OrganizationSsoProviders } from "./organization-sso-providers";

/**
 * `OrganizationSsoProviders` 组件契约。
 *
 * 该组件由 `ssoPlugin` 注册为组织设置页 `sso` 页签（见
 * `src/lib/auth/sso-plugin.test.ts`），渲染依赖组织上下文，故此处守卫模块
 * 可解析与导出面。
 */
it("organization-sso-providers 组件可加载并导出 OrganizationSsoProviders", () => {
  expect(typeof OrganizationSsoProviders).toBe("function");
});
