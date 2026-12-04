import { expect, it } from "bun:test";

import { authAdapterSchema } from "./adapter-schema";

it("adapter 映射包含 OAuth provider 7 模型 + jwks", () => {
  for (const key of [
    "oauthClient",
    "oauthResource",
    "oauthClientResource",
    "oauthRefreshToken",
    "oauthAccessToken",
    "oauthConsent",
    "oauthClientAssertion",
    "jwks",
  ]) {
    expect(authAdapterSchema).toHaveProperty(key);
  }
});
