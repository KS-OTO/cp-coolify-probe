import { getTableColumns } from "drizzle-orm";

/**
 * OAuth 提供方表 Schema 单元测试
 *
 * 用户故事：作为系统，我需要持久化第三方 OAuth2/OIDC 提供方配置
 * （providerId 唯一、enabled 默认关闭、type 枚举 oidc/oauth2），
 * 以便 better-auth 的 genericOAuth 插件动态挂载登录提供方。
 */
import { describe, it, expect } from "bun:test";

import { oauthProviders } from "@/db/schema/oauth-providers";

describe("OAuth 提供方表 schema (src/db/schema/oauth-providers.ts)", () => {
  describe("模块导出完整性", () => {
    it("应该导出 oauthProviders 表定义（PgTable 实例）", () => {
      expect(oauthProviders).toBeDefined();
      expect(typeof oauthProviders).toBe("object");
    });

    it("应该包含全部 22 个字段（v2.2 新增 4 列 + v2.2.5 roleClaim）", () => {
      const cols = getTableColumns(oauthProviders);
      expect(Object.keys(cols).toSorted()).toEqual(
        [
          "id",
          "providerId",
          "name",
          "type",
          "clientId",
          "clientSecret",
          "discoveryUrl",
          "authorizationUrl",
          "tokenUrl",
          "userinfoUrl",
          "scopes",
          "pkce",
          "enabled",
          "icon",
          "sortOrder",
          "createdAt",
          "updatedAt",
          // v2.2：角色能力声明与唯一字段
          "supportsRoles",
          "defaultLocalRole",
          "uniqueFields",
          "duplicatePolicy",
          // v2.2.5：外部角色来源
          "roleClaim",
        ].toSorted(),
      );
    });
  });

  describe("schema 结构验证", () => {
    it("providerId 应唯一且非空", () => {
      const cols = getTableColumns(oauthProviders);
      expect(cols.providerId.isUnique).toBe(true);
      expect(cols.providerId.notNull).toBe(true);
    });

    it("enabled 默认值为 false 且非空", () => {
      const cols = getTableColumns(oauthProviders);
      expect(cols.enabled.default).toBe(false);
      expect(cols.enabled.notNull).toBe(true);
    });

    it("type 应为 oidc/oauth2 枚举", () => {
      const cols = getTableColumns(oauthProviders);
      expect(cols.type.enumValues).toEqual(["oidc", "oauth2"]);
      expect(cols.type.notNull).toBe(true);
    });

    it("pkce 默认开启、sortOrder 默认为 0", () => {
      const cols = getTableColumns(oauthProviders);
      expect(cols.pkce.default).toBe(true);
      expect(cols.sortOrder.default).toBe(0);
    });

    it("scopes 为数组列，默认值为 [openid, profile, email]", () => {
      const cols = getTableColumns(oauthProviders);
      expect(cols.scopes.dataType).toBe("array");
      // 回归守护：曾经误写为 ["{openid,profile,email}"]（单元素、含花括号），
      // 会让 scopes 参数拼成非法值；默认值必须是三个独立元素。
      expect(cols.scopes.default).toEqual(["openid", "profile", "email"]);
    });
  });
});
