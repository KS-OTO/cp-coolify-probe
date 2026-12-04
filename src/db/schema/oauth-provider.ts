/**
 * better-auth 官方 OAuth Provider 插件表（`@better-auth/oauth-provider` 1.7.18）。
 *
 * 本系统作为 OAuth 2.1 / OIDC Provider（IdP）对外签发令牌时，插件会读写以下
 * 7 个模型（与 `@better-auth/oauth-provider` dist 的 `schema` 定义逐字对齐）：
 *
 * - `oauthClient`：注册的客户端（含 client_secret 哈希、redirect_uris、scopes）
 * - `oauthResource`：受保护资源（RFC 8707 资源指示器）
 * - `oauthClientResource`：客户端 ↔ 资源多对多链接（复合唯一）
 * - `oauthRefreshToken`：不透明刷新令牌（哈希存储，绑定会话/用户）
 * - `oauthAccessToken`：不透明访问令牌（仅无 JWT 资源受众时落库）
 * - `oauthConsent`：用户对客户端/资源的授权记录
 * - `oauthClientAssertion`：`private_key_jwt` 一次性断言（jti 防重放）
 *
 * @remarks
 * - 模型名（adapter 键）为驼峰，物理表名为 snake_case；
 * - `string[]` 映射 PostgreSQL `text[]`，`json` 映射 `jsonb`（drizzle 直接
 *   接受 JS 数组/对象，better-auth drizzle adapter 不做二次序列化）；
 * - 官方 `required:true` 的字段一律 NOT NULL；可选字段可空，避免插件省略
 *   写入时触发 NOT NULL 违约；
 * - `createdAt` / `updatedAt` 官方不保证写入，故给 DB 默认值；
 * - 所有表必须注册进 `authAdapterSchema`（config.ts）与 `cliAdapterSchema`
 *   （cli.ts），否则插件 DB 操作抛「model not found」。
 * - `oauthClient.clientId` 是业务唯一键；`id` 仍是 adapter 生成的主键。
 */
import { sql } from "drizzle-orm";

import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { sessions, users } from "./users";

/** OAuth 客户端表（插件模型 `oauthClient`） */
export const oauthClient = pgTable(
  "oauth_client",
  {
    /** 主键（adapter 生成） */
    id: text("id").primaryKey(),
    /** 客户端标识（授权请求 `client_id`，全局唯一） */
    clientId: text("client_id").notNull().unique(),
    /** 客户端密钥哈希（`storeClientSecret: "hashed"`；公共客户端为空） */
    clientSecret: text("client_secret"),
    /** CIMD 客户端来源标识 */
    clientDiscoveryId: text("client_discovery_id"),
    /** 是否停用（停用后不能再签发新令牌） */
    disabled: boolean("disabled").notNull().default(false),
    /** 是否跳过授权同意页（仅可信客户端由管理端设置） */
    skipConsent: boolean("skip_consent"),
    /** 是否允许 RP-Initiated Logout */
    enableEndSession: boolean("enable_end_session"),
    /** `sub` 类型（public / pairwise） */
    subjectType: text("subject_type"),
    /** 客户端可请求的 scope 集合 */
    scopes: text("scopes").array(),
    /** client_credentials 授权可用的 scope（非空才允许该 grant） */
    clientCredentialsScopes: text("client_credentials_scopes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** 个人所有者（账号删除后保留客户端，置空） */
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    /** 创建时间（插件不保证写入，DB 默认值兜底） */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 更新时间（插件不保证写入，DB 默认值兜底） */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** 展示名称（同意页） */
    name: text("name"),
    /** 应用主页 */
    uri: text("uri"),
    /** 应用 Logo URL */
    icon: text("icon"),
    /** 联系邮箱列表 */
    contacts: text("contacts").array(),
    /** 服务条款 URL */
    tos: text("tos"),
    /** 隐私政策 URL */
    policy: text("policy"),
    /** 软件标识（RFC 7591） */
    softwareId: text("software_id"),
    /** 软件版本（RFC 7591） */
    softwareVersion: text("software_version"),
    /** 软件声明（RFC 7591） */
    softwareStatement: text("software_statement"),
    /** 允许的回调地址（精确匹配；必填） */
    redirectUris: text("redirect_uris").array().notNull(),
    /** 登出后允许的回跳地址 */
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    /** 后端通道登出地址 */
    backchannelLogoutUri: text("backchannel_logout_uri"),
    /** 后端通道登出是否携带 session id */
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    /** 令牌端点客户端认证方式（none/client_secret_basic/client_secret_post/private_key_jwt） */
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    /** 应用类型（web / native） */
    applicationType: text("application_type"),
    /** 内联 JWK Set（private_key_jwt） */
    jwks: text("jwks"),
    /** 远程 JWK Set 地址 */
    jwksUri: text("jwks_uri"),
    /** 允许的 grant 类型 */
    grantTypes: text("grant_types").array(),
    /** 允许的 response 类型 */
    responseTypes: text("response_types").array(),
    /** 是否强制 PKCE */
    requirePKCE: boolean("require_pkce"),
    /** 是否强制 DPoP 绑定访问令牌 */
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").notNull().default(false),
    /** 组织所有者 / 应用自有引用 */
    referenceId: text("reference_id"),
    /** 自由元数据（jsonb） */
    metadata: jsonb("metadata"),
  },
  (table) => [index("oauth_client_user_id_idx").on(table.userId)],
);

/** 受保护资源表（插件模型 `oauthResource`，RFC 8707） */
export const oauthResource = pgTable("oauth_resource", {
  /** 主键（adapter 生成） */
  id: text("id").primaryKey(),
  /** 资源标识（授权请求 `resource` 参数，绝对 URI） */
  identifier: text("identifier").notNull().unique(),
  /** 资源展示名 */
  name: text("name").notNull(),
  /** 访问令牌寿命（秒；null = 插件默认） */
  accessTokenTtl: integer("access_token_ttl"),
  /** 刷新令牌寿命（秒；null = 插件默认） */
  refreshTokenTtl: integer("refresh_token_ttl"),
  /** JWT 签名算法 */
  signingAlgorithm: text("signing_algorithm"),
  /** JWT 签名密钥 ID */
  signingKeyId: text("signing_key_id"),
  /** 该资源允许的 scope */
  allowedScopes: text("allowed_scopes").array(),
  /** 该资源的自定义声明（jsonb） */
  customClaims: jsonb("custom_claims"),
  /** 是否强制 DPoP 绑定 */
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required")
    .notNull()
    .default(false),
  /** 是否停用 */
  disabled: boolean("disabled").notNull().default(false),
  /** 创建时间 */
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** 更新时间 */
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** 策略版本（插件写入，默认 1） */
  policyVersion: integer("policy_version").notNull().default(1),
  /** 自由元数据（jsonb） */
  metadata: jsonb("metadata"),
});

/** 客户端 ↔ 资源链接表（插件模型 `oauthClientResource`，复合唯一） */
export const oauthClientResource = pgTable(
  "oauth_client_resource",
  {
    /** 主键（adapter 生成） */
    id: text("id").primaryKey(),
    /** 客户端标识 */
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    /** 资源标识 */
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    /** 自由元数据（jsonb） */
    metadata: jsonb("metadata"),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("oauth_client_resource_client_id_idx").on(table.clientId),
    index("oauth_client_resource_resource_id_idx").on(table.resourceId),
    uniqueIndex("oauth_client_resource_pair_idx").on(table.clientId, table.resourceId),
  ],
);

/** 刷新令牌表（插件模型 `oauthRefreshToken`） */
export const oauthRefreshToken = pgTable(
  "oauth_refresh_token",
  {
    /** 主键（adapter 生成） */
    id: text("id").primaryKey(),
    /** 令牌哈希（唯一） */
    token: text("token").notNull().unique(),
    /** 所属客户端 */
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId),
    /** 绑定的本地会话（会话删除后置空） */
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    /** 令牌所属用户 */
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 组织/应用引用 */
    referenceId: text("reference_id"),
    /** 授权码记录 ID（防重放追踪） */
    authorizationCodeId: text("authorization_code_id"),
    /** 资源受众 */
    resources: text("resources").array(),
    /** 请求的 UserInfo claims */
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    /** 过期时间 */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 吊销时间 */
    revoked: timestamp("revoked", { withTimezone: true }),
    /** 最近轮换时间 */
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    /** 轮换重放响应（允许窗口内重放同一响应） */
    rotationReplayResponse: text("rotation_replay_response"),
    /** 轮换重放窗口截止 */
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", { withTimezone: true }),
    /** 认证时间（OIDC auth_time） */
    authTime: timestamp("auth_time", { withTimezone: true }),
    /** DPoP 绑定信息（jsonb） */
    confirmation: jsonb("confirmation"),
    /** 授权 scope（必填） */
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("oauth_refresh_token_client_id_idx").on(table.clientId),
    index("oauth_refresh_token_session_id_idx").on(table.sessionId),
    index("oauth_refresh_token_user_id_idx").on(table.userId),
    index("oauth_refresh_token_authorization_code_id_idx").on(table.authorizationCodeId),
  ],
);

/** 不透明访问令牌表（插件模型 `oauthAccessToken`；JWT 令牌不落库） */
export const oauthAccessToken = pgTable(
  "oauth_access_token",
  {
    /** 主键（adapter 生成） */
    id: text("id").primaryKey(),
    /** 令牌哈希（唯一） */
    token: text("token").notNull().unique(),
    /** 所属客户端 */
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId),
    /** 绑定的本地会话（会话删除后置空） */
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    /** 令牌所属用户（client_credentials 可空） */
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** 组织/应用引用 */
    referenceId: text("reference_id"),
    /** 授权码记录 ID */
    authorizationCodeId: text("authorization_code_id"),
    /** 资源受众 */
    resources: text("resources").array(),
    /** 请求的 UserInfo claims */
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    /** 来源刷新令牌 */
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id),
    /** 过期时间 */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 吊销时间 */
    revoked: timestamp("revoked", { withTimezone: true }),
    /** DPoP 绑定信息（jsonb） */
    confirmation: jsonb("confirmation"),
    /** 授权 scope（必填） */
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("oauth_access_token_client_id_idx").on(table.clientId),
    index("oauth_access_token_session_id_idx").on(table.sessionId),
    index("oauth_access_token_user_id_idx").on(table.userId),
    index("oauth_access_token_authorization_code_id_idx").on(table.authorizationCodeId),
    index("oauth_access_token_refresh_id_idx").on(table.refreshId),
  ],
);

/** 授权同意表（插件模型 `oauthConsent`；按用户/客户端/引用存储） */
export const oauthConsent = pgTable(
  "oauth_consent",
  {
    /** 主键（adapter 生成） */
    id: text("id").primaryKey(),
    /** 客户端标识 */
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId),
    /** 授权的用户 */
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** 组织/应用引用 */
    referenceId: text("reference_id"),
    /** 授权资源 */
    resources: text("resources").array(),
    /** 请求的 UserInfo claims */
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    /** 授权 scope（必填） */
    scopes: text("scopes").array().notNull(),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 更新时间 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("oauth_consent_client_id_idx").on(table.clientId),
    index("oauth_consent_user_id_idx").on(table.userId),
  ],
);

/** `private_key_jwt` 断言防重放表（插件模型 `oauthClientAssertion`） */
export const oauthClientAssertion = pgTable("oauth_client_assertion", {
  /** 主键：断言标识摘要（重复 jti 依靠主键冲突原子拒绝） */
  id: text("id").primaryKey(),
  /** 断言过期时间（过期后可安全清理） */
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** OAuth 客户端行类型 */
export type OAuthClientRow = typeof oauthClient.$inferSelect;
/** OAuth 资源行类型 */
export type OAuthResourceRow = typeof oauthResource.$inferSelect;
/** OAuth 客户端资源链接行类型 */
export type OAuthClientResourceRow = typeof oauthClientResource.$inferSelect;
/** OAuth 刷新令牌行类型 */
export type OAuthRefreshTokenRow = typeof oauthRefreshToken.$inferSelect;
/** OAuth 访问令牌行类型 */
export type OAuthAccessTokenRow = typeof oauthAccessToken.$inferSelect;
/** OAuth 授权同意行类型 */
export type OAuthConsentRow = typeof oauthConsent.$inferSelect;
/** OAuth 客户端断言行类型 */
export type OAuthClientAssertionRow = typeof oauthClientAssertion.$inferSelect;
