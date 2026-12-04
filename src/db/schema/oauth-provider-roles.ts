import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { oauthProviders } from "./oauth-providers";

/**
 * OAuth 角色规则表（v2.2 契约 §2.4）。
 *
 * 第三方平台角色 → 本地角色映射 + 允许/拒绝准入。
 * - `access='denied'` 时 `mappedRole` 仍必填（记录意图，便于一键切换）
 * - 支持角色的源（supports_roles=true）未配置规则的外部角色默认拒绝登录
 * - 删除提供方时规则级联清理（FK ON DELETE CASCADE）
 */
export const oauthProviderRoles = pgTable(
  "oauth_provider_roles",
  {
    /** 主键（Nano ID 21 字符） */
    id: text("id").primaryKey(),
    /** 外部认证源（provider_id 唯一键） */
    providerId: text("provider_id")
      .notNull()
      .references(() => oauthProviders.providerId, { onDelete: "cascade" }),
    /** 第三方角色名（如 Casdoor role-app-normal-user） */
    externalRole: text("external_role").notNull(),
    /** 准入：allowed / denied */
    access: text("access", { enum: ["allowed", "denied"] })
      .notNull()
      .default("allowed"),
    /** 映射的本地角色（须在角色目录，服务层校验） */
    mappedRole: text("mapped_role").notNull(),
    /** 管理员备注 */
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex().on(table.providerId, table.externalRole),
    // 按源查询规则（登录判定热路径）
    // uniqueIndex 已覆盖 (providerId, externalRole) 前缀，无需额外索引
  ],
);

/** oauth_provider_roles 表单行类型 */
export type OAuthProviderRole = typeof oauthProviderRoles.$inferSelect;
/** oauth_provider_roles 插入类型 */
export type NewOAuthProviderRole = typeof oauthProviderRoles.$inferInsert;
