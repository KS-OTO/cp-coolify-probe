import { expect, it } from "bun:test";

import { getOAuthProviderLocalization } from "./oauth-provider-localization";

it("OAuth provider 三语文案可按 locale 获取", () => {
  expect(getOAuthProviderLocalization("zh-CN")).toBeDefined();
  expect(getOAuthProviderLocalization("zh-HK")).toBeDefined();
  expect(getOAuthProviderLocalization("en")).toBeUndefined();
});
