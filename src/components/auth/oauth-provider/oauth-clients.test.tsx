/**
 * 官方 OAuth Clients registry 组件的挂载契约（行为由 admin OAuth client E2E 覆盖）。
 */
import { describe, expect, it } from "bun:test";

import { OrganizationOAuthClients, OAuthClients, UserOAuthClients } from "./oauth-clients";

describe("OAuth clients registry exports", () => {
  it("导出官方通用组件与 user/organization 包装件", () => {
    expect(typeof OAuthClients).toBe("function");
    expect(typeof UserOAuthClients).toBe("function");
    expect(typeof OrganizationOAuthClients).toBe("function");
  });
});
