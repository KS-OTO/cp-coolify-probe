/**
 * better-auth 官方 SSO 插件表（`@better-auth/sso` 1.7.18，组织级 SSO）。
 *
 * 字段逐字对齐插件 schema（`@better-auth/sso` dist 的 `schema.ssoProvider`）：
 * - `issuer` / `domain` / `providerId` 必填，`providerId` 全局唯一
 *   （官方按 providerId 去重，重复注册返回 422）；
 * - `oidcConfig` / `samlConfig` 是插件 `JSON.stringify` 后的**文本**列
 *   （官方 type "string"，读侧自行 parse），不是 jsonb；
 * - `userId` 为创建者（个人 provider），`organizationId` 为组织归属
 *   （`organization: true` 时插件按组织隔离 provider）；
 * - `domainVerified` 仅在服务端开启 `domainVerification.enabled` 时由插件读写
 *   （TXT 记录校验；未验证的 provider 不参与邮箱域 SSO 发现）。
 *
 * @remarks
 * - 模型名 `ssoProvider` 必须注册进 drizzle adapter schema map
 *   （`src/lib/auth/config.ts` 的 `authAdapterSchema`），否则插件全部 DB 操作抛
 *   「model ssoProvider not found」；
 * - better-auth 不写入 `createdAt` / `updatedAt`（adapter 不做时间戳注入），
 *   故两列必须带 DB 默认值，否则插件 insert 触发 NOT NULL 违约；
 * - `userId` 采用 `set null`：账号被删除时保留组织级 provider（否则组织 SSO
 *   登录随创建者账号一起消失，且硬删会因外键约束失败）；`organizationId`
 *   采用 `cascade`：组织删除即回收其全部 provider。
 */
import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { organizationTable } from "./organization-plugin";
import { users } from "./users";

/** SSO 提供方表（better-auth `ssoProvider` 模型） */
export const ssoProvider = pgTable(
  "sso_provider",
  {
    /** 主键（better-auth 生成） */
    id: text("id").primaryKey(),
    /** IdP issuer（OIDC issuer / SAML entityID） */
    issuer: text("issuer").notNull(),
    /** OIDC 配置（JSON 文本，含 clientId/clientSecret/各端点/mapping 等） */
    oidcConfig: text("oidc_config"),
    /** SAML 配置（JSON 文本，含 entryPoint/cert/idpMetadata 等） */
    samlConfig: text("saml_config"),
    /** 创建者（组织 provider 可能为空；账号删除后置空以保留组织登录能力） */
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    /** 提供方标识（登录时 `signIn.sso({ providerId })` 的取值，全局唯一） */
    providerId: text("provider_id").notNull().unique(),
    /** 归属组织（注册时校验成员 owner/admin 权限） */
    organizationId: text("organization_id").references(() => organizationTable.id, {
      onDelete: "cascade",
    }),
    /** 邮箱域名（可逗号分隔多域；用于登录邮箱 → provider 发现） */
    domain: text("domain").notNull(),
    /** 域名所有权是否已通过 DNS TXT 校验 */
    domainVerified: boolean("domain_verified").default(false),
    /** 创建时间（插件不写入，由 DB 默认值填充） */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 更新时间（插件不写入，由 DB 默认值填充） */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // 组织维度列表（`/sso/providers` 按 organizationId 过滤）
    index("sso_provider_organization_id_idx").on(table.organizationId),
    // 个人 provider 配额统计（providersLimit 按 userId 计数）
    index("sso_provider_user_id_idx").on(table.userId),
    // providerId 列级 .unique() 已自带唯一索引（官方 schema 亦未额外声明）
  ],
);

/** SSO 提供方行类型 */
export type SsoProviderRow = typeof ssoProvider.$inferSelect;
/** SSO 提供方插入类型 */
export type NewSsoProviderRow = typeof ssoProvider.$inferInsert;
