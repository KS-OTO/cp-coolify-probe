import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { jwks } from "./jwks";
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
} from "./oauth-provider";

/** 官方 OAuth Provider 模型 → 物理表名（插件按模型名查找，列名固定 snake_case） */
const TABLES = {
  oauthClient: [oauthClient, "oauth_client"],
  oauthResource: [oauthResource, "oauth_resource"],
  oauthClientResource: [oauthClientResource, "oauth_client_resource"],
  oauthRefreshToken: [oauthRefreshToken, "oauth_refresh_token"],
  oauthAccessToken: [oauthAccessToken, "oauth_access_token"],
  oauthConsent: [oauthConsent, "oauth_consent"],
  oauthClientAssertion: [oauthClientAssertion, "oauth_client_assertion"],
  jwks: [jwks, "jwks"],
} as const;

describe("OAuth Provider schema 契约", () => {
  it("7 个插件模型 + jwks 均使用 snake_case 物理表名", () => {
    for (const [model, [table, tableName]] of Object.entries(TABLES)) {
      expect(getTableConfig(table).name).toBe(tableName);
      expect(model.length).toBeGreaterThan(0);
    }
  });

  it("oauth_client 的关键列与唯一约束存在（clientId / redirectUris / scopes）", () => {
    const config = getTableConfig(oauthClient);
    const columns = Object.fromEntries(config.columns.map((column) => [column.name, column]));
    expect(columns.client_id?.notNull).toBe(true);
    expect(columns.redirect_uris?.notNull).toBe(true);
    expect(columns.scopes?.columnType).toBe("PgArray");
    expect(columns.client_secret?.notNull).toBe(false);
    expect(config.columns.some((column) => column.name === "client_id" && column.isUnique)).toBe(true);
  });

  it("oauth_client_resource 复合唯一索引覆盖 (client_id, resource_id)", () => {
    const config = getTableConfig(oauthClientResource);
    const unique = config.indexes.find((index) => index.config.unique);
    expect(unique).toBeDefined();
    expect(unique?.config.columns.map((column) => ("name" in column ? column.name : undefined))).toEqual([
      "client_id",
      "resource_id",
    ]);
  });

  it("oauth_consent / oauth_client_assertion 的必填列非空", () => {
    const consent = getTableConfig(oauthConsent);
    const assertion = getTableConfig(oauthClientAssertion);
    expect(consent.columns.find((column) => column.name === "scopes")?.notNull).toBe(true);
    expect(assertion.columns.find((column) => column.name === "expires_at")?.notNull).toBe(true);
  });
});
