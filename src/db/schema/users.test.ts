/**
 * 用户故事：作为系统，我需要定义 better-auth 兼容的用户、账户、会话、验证四张标准表，
 * 以便支持 Casdoor OIDC 联邦登录、Email+Password 本地登录和会话管理；
 * 同时以 Nano ID 作主键（防 ID 遍历），并让「停用/禁用」这类账号状态有独立列可查。
 *
 * 断言方式：`getTableConfig` 读取 DDL 形状（会实例化列外键与索引回调），
 * `extractTablesRelationalConfig` 执行 relations 回调并返回真实关系对象，
 * 因此断言的是外键目标、唯一约束与关系映射，而不是「导出存在」。
 */
import { describe, it, expect } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";
import { createMany, createOne, extractTablesRelationalConfig } from "drizzle-orm/relations";

import {
  accounts,
  accountsRelations,
  sessions,
  sessionsRelations,
  userRoleValues,
  users,
  usersRelations,
  verifications,
} from "./users";

const relationalConfig = extractTablesRelationalConfig(
  { users, accounts, sessions, verifications, usersRelations, accountsRelations, sessionsRelations },
  (table) => ({ one: createOne(table), many: createMany(table) }),
);

describe("用户表 schema (src/db/schema/users.ts)", () => {
  describe("users 表", () => {
    const config = getTableConfig(users);

    it("表名与物理列集合固定", () => {
      expect(config.name).toBe("users");
      expect(config.columns.map((column) => column.name).toSorted()).toEqual(
        [
          "id",
          "email",
          "email_verified",
          "name",
          "image",
          "username",
          "display_username",
          "role",
          "banned",
          "ban_reason",
          "ban_expires",
          "external_role",
          "external_role_provider",
          "bio",
          "timezone",
          "locale",
          "two_factor_enabled",
          "must_change_password",
          "oauth_roles",
          "phone_number",
          "phone_number_verified",
          "last_auth_at",
          "home_region",
          "created_at",
          "last_login_method",
          "updated_at",
        ].toSorted(),
      );
    });

    it("主键为 id，邮箱唯一但可空（联邦登录可能无邮箱）；phone 幽灵列已删除（A-58）", () => {
      expect(users.id.primary).toBe(true);
      expect(users.email.isUnique).toBe(true);
      expect(users.email.notNull).toBe(false);
      // A-58：phone/phone_verified 与官方 phone-number 插件命名不一致且未注册
      // additionalFields（幽灵列）；A-58 删除的列名保持不复现
      expect(config.columns.some((column) => column.name === "phone")).toBe(false);
      expect(config.columns.some((column) => column.name === "phone_verified")).toBe(false);
    });

    it("phoneNumber 插件列：phone_number 唯一可空 + phone_number_verified 默认 false", () => {
      // Phase 5：官方 phoneNumber 插件字段（唯一约束防同一号码多账号绑定）
      expect(users.phoneNumber.isUnique).toBe(true);
      expect(users.phoneNumber.notNull).toBe(false);
      expect(users.phoneNumberVerified.notNull).toBe(true);
      expect(users.phoneNumberVerified.default).toBe(false);
    });

    it("默认值：未验证/未禁用/角色 normal-user/未开启 2FA/无强制改密标记", () => {
      expect(users.emailVerified.default).toBe(false);
      expect(users.emailVerified.notNull).toBe(true);
      expect(users.banned.default).toBe(false);
      expect(users.role.default).toBe("normal-user");
      expect(users.twoFactorEnabled.default).toBe(false);
      // A-37（W7 写路径、W1/守卫消费）：管理员建号/重置密码置 true，自助改密成功置 false
      expect(users.mustChangePassword.default).toBe(false);
      expect(users.mustChangePassword.notNull).toBe(true);
    });

    it("角色枚举值固定为 admin/normal-user/paid-user", () => {
      expect(userRoleValues).toEqual(["admin", "normal-user", "paid-user"]);
      expect(userRoleValues.length).toBe(3);
    });

    it("name 非空、时间戳自动填充、封禁信息可空", () => {
      expect(users.name.notNull).toBe(true);
      expect(users.createdAt.hasDefault).toBe(true);
      expect(users.updatedAt.hasDefault).toBe(true);
      expect(users.banReason.notNull).toBe(false);
      expect(users.banExpires.notNull).toBe(false);
    });

    it("oauth_roles 收紧 NOT NULL + 空串默认（A-82 安全不变量：签名角色载荷列不可被普通写路径置空）", () => {
      // 迁移 0025 先 UPDATE oauth_roles='' WHERE IS NULL 再 SET NOT NULL；
      // better-auth 写路径缺键时走列 default（W1 已核 additionalFields required:false 相容）
      expect(users.oauthRoles.notNull).toBe(true);
      expect(users.oauthRoles.default).toBe("");
    });
  });

  describe("accounts 表", () => {
    const config = getTableConfig(accounts);

    it("(provider_id, account_id) 唯一，防同源账号重复绑定", () => {
      const compositeUnique = config.indexes.find(
        (entry) =>
          entry.config.unique &&
          entry.config.columns.some((column) => "name" in column && column.name === "provider_id") &&
          entry.config.columns.some((column) => "name" in column && column.name === "account_id"),
      );
      expect(compositeUnique).toBeDefined();
      expect(compositeUnique?.config.columns.map((column) => ("name" in column ? column.name : "")).toSorted()).toEqual(
        ["account_id", "provider_id"],
      );
    });

    it("user_id 外键指向 users.id 且级联删除，并有 userId 索引", () => {
      expect(config.foreignKeys).toHaveLength(1);
      const [foreignKey] = config.foreignKeys;
      const reference = foreignKey.reference();
      expect(reference.foreignTable).toBe(users);
      expect(reference.columns.map((column) => column.name)).toEqual(["user_id"]);
      expect(reference.foreignColumns.map((column) => column.name)).toEqual(["id"]);
      expect(foreignKey.onDelete).toBe("cascade");
      expect(
        config.indexes.some((entry) =>
          entry.config.columns.some((column) => "name" in column && column.name === "user_id"),
        ),
      ).toBe(true);
    });

    it("1.7.0–1.7.2 遗留 issuer 死列已删除（A-57；1.7.14 核心 account 表无此字段）", () => {
      expect(config.columns.some((column) => column.name === "issuer")).toBe(false);
      expect(accounts.password.notNull).toBe(false);
      expect(accounts.accessToken.notNull).toBe(false);
      expect(accounts.refreshToken.notNull).toBe(false);
      expect(accounts.accessTokenExpiresAt.notNull).toBe(false);
    });
  });

  describe("sessions 表", () => {
    const config = getTableConfig(sessions);

    it("token 唯一且非空，expires_at 非空", () => {
      expect(sessions.token.isUnique).toBe(true);
      expect(sessions.token.notNull).toBe(true);
      expect(sessions.expiresAt.notNull).toBe(true);
    });

    it("user_id 外键级联删除，activeOrganizationId 可空（插件字段）", () => {
      const [foreignKey] = config.foreignKeys;
      const reference = foreignKey.reference();
      expect(reference.foreignTable).toBe(users);
      expect(foreignKey.onDelete).toBe("cascade");
      expect(sessions.activeOrganizationId.notNull).toBe(false);
      expect(sessions.impersonatedBy.notNull).toBe(false);
    });
  });

  describe("verifications 表", () => {
    it("表名与列集合固定，令牌值非空", () => {
      expect(getTableConfig(verifications).name).toBe("verifications");
      expect(verifications.identifier.notNull).toBe(true);
      expect(verifications.value.notNull).toBe(true);
      expect(verifications.expiresAt.notNull).toBe(true);
    });

    it("identifier 建索引（A-16/ARCH-P1-7：官方 field index:true；缺失时每次校验/消费验证码顺序扫）", () => {
      const identifierIndex = getTableConfig(verifications).indexes.find((entry) =>
        entry.config.columns.some((column) => "name" in column && column.name === "identifier" && !entry.config.unique),
      );
      expect(identifierIndex).toBeDefined();
      expect(identifierIndex?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual([
        "identifier",
      ]);
    });
  });

  describe("relations 关系映射", () => {
    it("users 一对多 accounts/sessions", () => {
      const relations = relationalConfig.tables.users.relations;
      expect(relations.accounts.referencedTableName).toBe("accounts");
      expect(relations.sessions.referencedTableName).toBe("sessions");
    });

    it("accounts / sessions 多对一 users，且关联列一致", () => {
      const accountUser = relationalConfig.tables.accounts.relations.user;
      expect(accountUser.referencedTableName).toBe("users");

      const sessionUser = relationalConfig.tables.sessions.relations.user;
      expect(sessionUser.referencedTableName).toBe("users");
    });
  });
});
