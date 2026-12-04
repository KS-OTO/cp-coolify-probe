/**
 * better-auth 标准 Schema（用户与会话管理）
 *
 * - `users` / `accounts` / `sessions` / `verifications` 四张表完全对齐 better-auth 官方
 * - 用户主键采用 Nano ID（21 字符 URL-safe），不暴露自增 ID
 * - 关联 Casdoor OIDC 时，`accounts.providerId = "casdoor"`
 *
 * @remarks
 * - 若 better-auth 大版本升级，请同步对照 https://better-auth.com/docs/concepts/database#schema
 * - 字段顺序与官方一致，便于对照文档
 * - `relations()` 在本文件统一声明，避免散落
 */
import { relations } from "drizzle-orm";

import { boolean, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { usernameColumns } from "./username";

/**
 * 角色枚举（业务系统 RBAC，v2.2 目录化）
 *
 * - `admin`：超级管理员（全权限）
 * - `normal-user`：普通用户（仅访问自有资源）
 * - `paid-user`：付费用户（本版本权限与 normal-user 相同，付费能力点 P2）
 *
 * @remarks
 * - v2.2 起 users.role 同时接受自定义角色名（目录白名单校验在服务层，见 role-guard.ts）
 * - 旧值 'user' 随迁移 M2 归一为 'normal-user'（不留别名）
 */
export const userRoleValues = ["admin", "normal-user", "paid-user"] as const;
export type UserRole = (typeof userRoleValues)[number];

/**
 * 用户表
 *
 * - 主键使用 Nano ID 21 字符（防 ID 遍历、URL 友好）
 * - `email` 唯一但允许 NULL（Casdoor 联邦登录可能未授权邮箱）
 * - `emailVerified`：boolean 标记（better-auth 要求）
 * - `banned`：被禁用标记（管理员操作）
 * - `role`：业务角色（admin / user）
 * - `username` / `displayUsername`：better-auth username 插件字段（登录名唯一可空 /
 *   展示名），列定义见 `./username.ts`
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  name: text("name").notNull(),
  image: text("image"),
  /**
   * `username` 插件列（username 唯一可空 / displayUsername 展示名）。
   * 列定义与说明见 `./username.ts`，此处只做物理位置编排。
   */
  ...usernameColumns,
  role: text("role").notNull().default("normal-user"),
  banned: boolean("banned").notNull().default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
  /** 最近一次 OAuth 登录的外部角色名快照（v2.2，如 Casdoor role-app-normal-user） */
  externalRole: text("external_role"),
  /** 外部角色快照来源 providerId（v2.2，多源归属防 sync 聚合污染） */
  externalRoleProvider: text("external_role_provider"),
  /** 用户个人简介（U02 资料页） */
  bio: text("bio"),
  /** IANA 时区（U04 偏好设置，默认 Asia/Shanghai） */
  timezone: text("timezone"),
  /** 语言偏好（U04 偏好设置，zh-CN/zh-HK/en） */
  locale: text("locale"),
  /** 两步验证是否启用（twoFactor 插件要求，契约 §5.10） */
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  /**
   * 管理员建号/重置密码后的「首登强制改密」标记（A-37，W7 写路径 / 登录守卫消费）。
   * 有 DB 默认值——better-auth 官方写路径不带此列，不受 validateSchema 恢复影响。
   */
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  /**
   * 用户 OAuth 角色快照（SSO 同步；better-auth additionalFields oauthRoles）。
   * A-82（W1 批准 2026-10-30）：HMAC 签名载荷列收紧 NOT NULL + 空串默认——
   * 普通写路径不可置空；缺键创建走列 default（additionalFields required:false
   * 相容性 W1 已核）；显式 null 是唯一破口，better-auth 不回填未知 additionalField。
   * 迁移 0025 先 `UPDATE oauth_roles='' WHERE IS NULL` 再 SET NOT NULL。
   */
  oauthRoles: text("oauth_roles").notNull().default(""),
  /**
   * 手机号（官方 phoneNumber 插件字段，规范化后仅数字：CN 11 位 / 国际 国家码+号码）。
   *
   * 唯一但可空：未绑定手机号的存量用户不受影响；换绑经插件
   * `/phone-number/verify`（updatePhoneNumber=true）写入，重复号码由唯一约束拒绝。
   */
  phoneNumber: text("phone_number").unique(),
  /** 手机号是否已验证（插件置位；绑定/换绑成功即为 true） */
  phoneNumberVerified: boolean("phone_number_verified").notNull().default(false),
  /**
   * 最近一次认证时间（后台 session 或 APP JWT；两路取 greatest）。
   * 由 `session.create.after` 与 APP 验签成功分支节流写入。
   */
  lastAuthAt: timestamp("last_auth_at", { withTimezone: true }),
  /** 用户主区（多地域路由；P5 前仅预留，不参与业务判断） */
  homeRegion: text("home_region"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** 最近使用的登录方式（last-login-method 插件自动填充） */
  lastLoginMethod: text("last_login_method"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 第三方账户表（OAuth 联邦账号）
 *
 * - 一对多关联 users（一用户可绑定多个 OAuth 提供方）
 * - 复合主键 (providerId, accountId)：同一 provider 下的账号唯一
 * - `accessToken` / `refreshToken` / `idToken` 用于 API 调用与续期
 */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    // A-57：`issuer` 为 better-auth 1.7.0–1.7.2 遗留死列（1.7.3 起 credential
    // 账号匹配改由 (providerId, accountId) 承载，1.7.14 核心 account 表无此字段，
    // schema-diff 亦标注「1.7.0–1.7.2 遗留」）。旧注释声称「缺失会 401/500」系误导，
    // 列与 users-admin 写入点一并移除（迁移 0022；credential 登录 E2E 复验归 W1/W8）。
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (account) => [
    uniqueIndex().on(account.providerId, account.accountId),
    // F6 多角色审查：密码变更审计/账户列表按 userId 高频过滤
    index().on(account.userId),
  ],
);

/**
 * 会话表
 *
 * - `token` 唯一（better-auth 签发的会话 token）
 * - `expiresAt` 控制有效期（默认 7 天）
 * - `ipAddress` / `userAgent` 用于异常检测
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /** organization 插件：当前活跃组织（v2.2，可空；setActiveOrganization 写此列） */
    activeOrganizationId: text("active_organization_id"),
    /** organization 插件 teams：当前活跃团队（setActiveTeam 写此列） */
    activeTeamId: text("active_team_id"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  // F6 多角色审查：会话列表/吊销/管理员视图按 userId 高频过滤 + 倒序排序
  (session) => [index().on(session.userId)],
);

/**
 * 验证令牌表（邮箱验证 / 密码重置 / Magic Link）
 *
 * - `identifier` 标识用户（邮箱 / 手机号）
 * - `value` 哈希后的令牌（原始值仅通过邮件/短信发送一次）
 * - `expiresAt` 默认 1 小时
 * - A-16/ARCH-P1-7：官方 `identifier` 声明 `index: true`（每次校验/消费验证码按
 *   identifier 过滤，缺索引即全表顺序扫）；schema-diff 不校验索引，需本表级索引
 *   显式对齐（迁移 0022 落 DB）
 */
export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

/* ============================================================
 * Relations
 * ============================================================ */

export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(accounts),
  sessions: many(sessions),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

/* ============================================================
 * Inferred Types
 * ============================================================ */

/** users 表单行类型 */
export type User = typeof users.$inferSelect;
/** users 表插入类型 */
export type NewUser = typeof users.$inferInsert;
/** accounts 表单行类型 */
export type Account = typeof accounts.$inferSelect;
/** sessions 表单行类型 */
export type Session = typeof sessions.$inferSelect;
/** verifications 表单行类型 */
export type Verification = typeof verifications.$inferSelect;
