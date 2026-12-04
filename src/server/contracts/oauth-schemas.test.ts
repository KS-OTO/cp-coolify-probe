/**
 * 用户故事：作为 API 调用开发者，我希望 oauth 域 schema 的 W4 元数据
 * （id 组件命名 + examples）完整注册，以便 OpenAPI 生成器产出命名组件
 * 与示例（US-API-03/06）。
 *
 * 验收标准：
 * - 基础枚举/对象 schema parse 可用
 * - W4 命名组件（OAuthProviderFullConfig 等）在全局注册表可见
 */
import { describe, it, expect } from "bun:test";

import {
  oauthProviderDetailSchema,
  oauthProviderListItemSchema,
  oauthRoleRuleSchema,
  oauthSyncResultSchema,
} from "./oauth-schemas";

describe("oauth-schemas（W13-c 拆分 + W4 元数据）", () => {
  it("oauthProviderDetailSchema parse 可用（含 supportsRoles 判定字段）", () => {
    const sample = {
      id: "V1StGXR8_Z5jdHi6B-myT",
      providerId: "casdoor",
      name: "Casdoor SSO",
      type: "oidc" as const,
      clientId: "cp-panel",
      clientSecretMasked: "cp-s***t-3f",
      discoveryUrl: "https://auth.example.com/.well-known/openid-configuration",
      authorizationUrl: null,
      tokenUrl: null,
      userinfoUrl: null,
      scopes: ["openid"],
      pkce: true,
      enabled: true,
      icon: "shield",
      sortOrder: 1,
      supportsRoles: true,
      defaultLocalRole: "normal-user",
      uniqueFields: ["sub"],
      duplicatePolicy: "bind",
      roleClaim: "roles" as const,
      createdAt: "2026-01-15T08:30:00Z",
      updatedAt: "2026-06-01T12:00:00Z",
    };

    const parsed = oauthProviderDetailSchema.parse(sample);

    expect(parsed.supportsRoles).toBe(true);
    expect(parsed.clientId).toBe("cp-panel");
  });

  it("W4 命名组件已注册（list/detail/rule/sync 四组件）", () => {
    const ids = [
      oauthProviderListItemSchema,
      oauthProviderDetailSchema,
      oauthRoleRuleSchema,
      oauthSyncResultSchema,
    ].map((s) => (s as unknown as { meta?: () => { id?: string } }).meta?.().id);

    expect(ids).toContain("OAuthProviderFullConfig");
  });
});
