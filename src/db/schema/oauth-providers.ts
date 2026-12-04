/**
 * OAuth 提供方配置表
 *
 * 存储第三方 OAuth2/OIDC 提供方的客户端配置，
 * 供 better-auth 的 genericOAuth 插件动态加载。
 *
 * - `type`: "oidc"（自动发现）或 "oauth2"（手动配置端点）
 * - `client_secret` 加密存储（AES-256-GCM，密钥由 BETTER_AUTH_SECRET 派生）
 * - `enabled=false` 时该提供方不出现在登录页
 *
 * @remarks
 * - provider_id 必须与 better-auth 中 signIn.social({ provider }) 的 provider 值一致
 * - type=oidc 时 discovery_url 必填，authorization_url/token_url/userinfo_url 可为空
 * - type=oauth2 时 authorization_url/token_url 必填
 */
import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** OAuth 提供方配置表 */
export const oauthProviders = pgTable("oauth_providers", {
  /** 主键（Nano ID 21 字符） */
  id: text("id").primaryKey(),
  /** better-auth providerId（如 "google" / "github" / "casdoor"），唯一 */
  providerId: text("provider_id").notNull().unique(),
  /** 显示名称（如 "Google" / "GitHub" / "Casdoor"） */
  name: text("name").notNull(),
  /** OAuth 类型：oidc（自动发现） 或 oauth2（手动配置端点） */
  type: text("type", { enum: ["oidc", "oauth2"] }).notNull(),
  /** OAuth Client ID */
  clientId: text("client_id").notNull(),
  /** OAuth Client Secret（AES-256-GCM 加密存储；v2.2 起可空——PKCE/public client 场景） */
  clientSecret: text("client_secret"),
  /** 是否支持角色 claim（v2.2）：oidc 默认 true、oauth2 默认 false */
  supportsRoles: boolean("supports_roles").notNull().default(false),
  /** 外部角色来源（v2.2.4）：roles（OIDC roles claim）/ type（Casdoor 用户类型）/ none */
  roleClaim: text("role_claim", { enum: ["roles", "type", "none"] })
    .notNull()
    .default("roles"),
  /** 无角色源（supports_roles=false）登录默认本地角色（v2.2，创建时必填，须在角色目录） */
  defaultLocalRole: text("default_local_role"),
  /** 全局唯一字段（v2.2）：email/id 多选，默认 ['email']（A-58 删 phone 幽灵列后 phone 为非法配置） */
  uniqueFields: text("unique_fields").array().notNull().default(["email"]),
  /** 冲突策略（v2.2）：MVP 仅 'reject'（'link' P2 预留） */
  duplicatePolicy: text("duplicate_policy", { enum: ["reject"] })
    .notNull()
    .default("reject"),
  /** OIDC Discovery URL（type=oidc 时必填，如 https://accounts.google.com/.well-known/openid-configuration） */
  discoveryUrl: text("discovery_url"),
  /** OAuth2 Authorization URL（type=oauth2 时必填） */
  authorizationUrl: text("authorization_url"),
  /** OAuth2 Token URL（type=oauth2 时必填） */
  tokenUrl: text("token_url"),
  /** OAuth2 UserInfo URL（type=oauth2 时常填） */
  userinfoUrl: text("userinfo_url"),
  /**
   * 请求的 scopes（默认 `["openid","profile","email"]`）。
   *
   * 注意：`text().array()` 的 default 必须给**数组元素**，给 `["{a,b,c}"]`
   * 会写成 Postgres 数组字面量 `{"{openid,profile,email}"}` —— 单个元素且带花括号，
   * 下游 `.split(" ")` 会拼出非法 scope。历史数据由迁移 0043 修正。
   */
  scopes: text("scopes").array().notNull().default(["openid", "profile", "email"]),
  /** 是否启用 PKCE（默认 true） */
  pkce: boolean("pkce").notNull().default(true),
  /** 是否启用（管理员切换） */
  enabled: boolean("enabled").notNull().default(false),
  /** 图标标识（lucide-react 图标名（如 brand-google/brand-github/globe，契约 §5.5 v2.0 变更）） */
  icon: text("icon"),
  /** 排序权重（登录页按钮按此排序，越小越靠前） */
  sortOrder: integer("sort_order").notNull().default(0),
  /** 创建时间 */
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** 更新时间 */
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** OAuth 提供方表单行类型 */
export type OAuthProvider = typeof oauthProviders.$inferSelect;
/** OAuth 提供方插入类型 */
export type NewOAuthProvider = typeof oauthProviders.$inferInsert;
