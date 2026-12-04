import { sql } from "drizzle-orm";

import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import {
  emailDeliverySourceValues,
  emailDeliveryStatusValues,
  emailManagementSourceValues,
  emailScenarioKeyValues,
  emailTemplateKindValues,
  type EmailDeliverySource,
  type EmailScenarioKey,
} from "@/lib/email/domain";

export {
  emailDeliverySourceValues,
  emailDeliveryStatusValues,
  emailManagementSourceValues,
  emailScenarioKeyValues,
  emailTemplateKindValues,
};
export type {
  EmailDeliverySource,
  EmailDeliveryStatus,
  EmailManagementSource,
  EmailScenarioKey,
} from "@/lib/email/domain";

/**
 * `auth_email_events.scenario` 的 DB CHECK 白名单（W6 所有，与迁移成对演进）。
 *
 * 关系口径：本数组必须是 `@/lib/email/domain`（W2）`authEmailEventScenarioValues`
 * 的**超集**（TS 白名单新增场景 → 必须先扩本数组并生成迁移，否则 email.test.ts
 * 漂移守护失败）；扩值迁移历史：0021 加 magic_link/organization_invitation，
 * 0025 加 email_changed（W1 改邮箱双通知），0026 加 email_otp（emailOTP 插件 +
 * 2FA 邮件因子）。
 */
export const authEmailEventScenarioAllowedValues = [
  "email_verification",
  "password_reset",
  "change_email_confirmation",
  "delete_account_verification",
  "password_changed",
  "magic_link",
  "organization_invitation",
  "email_changed",
  "email_otp",
] as const;

/** 认证邮件投递事件：敏感载荷加密保存，由 worker 异步发送。 */
export const authEmailEvents = pgTable(
  "auth_email_events",
  {
    id: text("id").primaryKey(),
    source: text("source").$type<EmailDeliverySource>().notNull().default("better_auth"),
    scenario: text("scenario").$type<EmailScenarioKey>().notNull(),
    recipientEncrypted: text("recipient_encrypted").notNull(),
    locale: text("locale"),
    variablesEncrypted: text("variables_encrypted").notNull(),
    status: text("status", { enum: ["pending", "processing", "sent", "dead"] as const })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    /** 当前路由已尝试次数（用于判定是否切换下一优先级） */
    routeAttempts: integer("route_attempts").notNull().default(0),
    /** 当前路由优先级游标（路由删除后仍可按值找下一档） */
    currentPriority: integer("current_priority"),
    gatewayId: text("gateway_id").references(() => emailGateways.id, { onDelete: "set null" }),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (table) => [
    index("auth_email_events_dispatch_idx").on(table.status, table.availableAt),
    index("auth_email_events_lease_idx").on(table.status, table.leaseExpiresAt),
    check(
      "auth_email_events_scenario_allowed",
      sql`${table.scenario} IN (${sql.join(
        authEmailEventScenarioAllowedValues.map((scenario) => sql.raw(`'${scenario}'`)),
        sql`, `,
      )})`,
    ),
    check("auth_email_events_attempts_nonnegative", sql`${table.attempts} >= 0`),
    check(
      "auth_email_events_state_consistent",
      sql`(${table.status} = 'processing' AND ${table.leaseExpiresAt} IS NOT NULL AND ${table.sentAt} IS NULL) OR (${table.status} = 'sent' AND ${table.leaseExpiresAt} IS NULL AND ${table.sentAt} IS NOT NULL) OR (${table.status} IN ('pending', 'dead') AND ${table.leaseExpiresAt} IS NULL AND ${table.sentAt} IS NULL)`,
    ),
  ],
);
export const emailProviders = pgTable(
  "email_providers",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id", { enum: emailManagementSourceValues })
      .notNull()
      .references(() => emailManagementSources.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    host: text("host").notNull(),
    port: integer("port").notNull(),
    secure: boolean("secure").notNull(),
    username: text("username").notNull(),
    passwordEncrypted: text("password_encrypted").notNull(),
    fromAddress: text("from_address").notNull(),
    fromName: text("from_name").notNull(),
    replyTo: text("reply_to"),
    /** 投递失败重试次数（0=不重试；总尝试次数 = maxRetries + 1） */
    maxRetries: integer("max_retries").notNull().default(5),
    enabled: boolean("enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_providers_source_id_idx").on(table.sourceId),
    check("email_providers_name_length", sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    check("email_providers_host_length", sql`char_length(${table.host}) BETWEEN 1 AND 253`),
    check("email_providers_port_allowed", sql`${table.port} IN (25, 465, 587, 1025, 2525)`),
    check(
      "email_providers_tls_matches_port",
      sql`(${table.port} = 465 AND ${table.secure}) OR (${table.port} <> 465 AND NOT ${table.secure})`,
    ),
    check("email_providers_username_length", sql`char_length(${table.username}) BETWEEN 1 AND 320`),
    check(
      "email_providers_from_name_length",
      sql`char_length(${table.fromName}) BETWEEN 1 AND 100`,
    ),
    check("email_providers_max_retries_range", sql`${table.maxRetries} BETWEEN 0 AND 5`),
  ],
);

/** 邮件网关（全局单例；承载每日限额时区等全局策略）。 */
export const emailGateways = pgTable(
  "email_gateways",
  {
    id: text("id").primaryKey(),
    /** 每日限额重置时区（IANA；默认 UTC） */
    timezone: text("timezone").notNull().default("UTC"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("email_gateways_singleton", sql`${table.id} = 'default'`),
    check("email_gateways_timezone_length", sql`char_length(${table.timezone}) BETWEEN 1 AND 64`),
  ],
);

/** 网关路由：勾选=存在一行；优先级越小越先发。 */
export const emailGatewayRoutes = pgTable(
  "email_gateway_routes",
  {
    id: text("id").primaryKey(),
    gatewayId: text("gateway_id")
      .notNull()
      .references(() => emailGateways.id, { onDelete: "cascade" }),
    providerId: text("provider_id")
      .notNull()
      .references(() => emailProviders.id, { onDelete: "restrict" }),
    priority: integer("priority").notNull(),
    dailyLimit: integer("daily_limit").notNull().default(300),
    /** 切换下一优先级前，对同一封邮件在本账号的重试次数（0=失败即切换） */
    maxRetries: integer("max_retries").notNull().default(5),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_gateway_routes_gateway_priority_unique").on(table.gatewayId, table.priority),
    uniqueIndex("email_gateway_routes_gateway_provider_unique").on(
      table.gatewayId,
      table.providerId,
    ),
    index("email_gateway_routes_priority_idx").on(table.gatewayId, table.priority),
    check("email_gateway_routes_priority_range", sql`${table.priority} BETWEEN 1 AND 100`),
    check("email_gateway_routes_daily_limit_range", sql`${table.dailyLimit} BETWEEN 1 AND 1000000`),
    check("email_gateway_routes_max_retries_range", sql`${table.maxRetries} BETWEEN 0 AND 5`),
  ],
);

/** 网关每日成功发送计数（按网关 + 账号 + 自然日）。 */
export const emailGatewayDailyUsage = pgTable(
  "email_gateway_daily_usage",
  {
    gatewayId: text("gateway_id")
      .notNull()
      .references(() => emailGateways.id, { onDelete: "cascade" }),
    providerId: text("provider_id")
      .notNull()
      .references(() => emailProviders.id, { onDelete: "cascade" }),
    usageDate: date("usage_date").notNull(),
    sentCount: integer("sent_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "email_gateway_daily_usage_pk",
      columns: [table.gatewayId, table.providerId, table.usageDate],
    }),
    index("email_gateway_daily_usage_date_idx").on(table.usageDate),
    check("email_gateway_daily_usage_sent_nonnegative", sql`${table.sentCount} >= 0`),
  ],
);

/** 在途额度预留（发送前占位，成功后记账，失败释放）。 */
export const emailGatewayUsageReservations = pgTable(
  "email_gateway_usage_reservations",
  {
    id: text("id").primaryKey(),
    gatewayId: text("gateway_id").notNull(),
    providerId: text("provider_id").notNull(),
    usageDate: date("usage_date").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "email_gateway_usage_reservations_usage_fk",
      columns: [table.gatewayId, table.providerId, table.usageDate],
      foreignColumns: [
        emailGatewayDailyUsage.gatewayId,
        emailGatewayDailyUsage.providerId,
        emailGatewayDailyUsage.usageDate,
      ],
    }).onDelete("cascade"),
    index("email_gateway_usage_reservations_active_idx").on(
      table.gatewayId,
      table.providerId,
      table.usageDate,
      table.expiresAt,
    ),
  ],
);

/** 固定 React Email 模板目录。 */
export const emailTemplates = pgTable(
  "email_templates",
  {
    id: text("id").primaryKey(),
    scenario: text("scenario", { enum: emailScenarioKeyValues }).notNull(),
    kind: text("kind", { enum: emailTemplateKindValues }).notNull().default("builtin"),
    name: text("name").notNull(),
    component: text("component").notNull(),
    subjectZhCn: text("subject_zh_cn").notNull(),
    subjectZhHk: text("subject_zh_hk").notNull(),
    subjectEn: text("subject_en").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_templates_scenario_name_unique").on(table.scenario, table.name),
    uniqueIndex("email_templates_id_scenario_unique").on(table.id, table.scenario),
    check("email_templates_name_length", sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    check(
      "email_templates_subject_length",
      sql`char_length(${table.subjectZhCn}) BETWEEN 1 AND 200 AND char_length(${table.subjectZhHk}) BETWEEN 1 AND 200 AND char_length(${table.subjectEn}) BETWEEN 1 AND 200`,
    ),
  ],
);

/** 邮件投递审计；不存收件地址、token、正文或凭据。 */
export const emailDeliveryLogs = pgTable(
  "email_delivery_logs",
  {
    id: text("id").primaryKey(),
    source: text("source", { enum: emailDeliverySourceValues }).notNull(),
    sourceId: text("source_id"),
    providerId: text("provider_id").references(() => emailProviders.id, { onDelete: "set null" }),
    /** 路由决策上下文（历史行可为空） */
    gatewayId: text("gateway_id").references(() => emailGateways.id, { onDelete: "set null" }),
    priority: integer("priority"),
    attemptNo: integer("attempt_no"),
    providerNameSnapshot: text("provider_name_snapshot"),
    durationMs: integer("duration_ms"),
    scenario: text("scenario", { enum: emailScenarioKeyValues }).notNull(),
    recipientHash: text("recipient_hash").notNull(),
    status: text("status", { enum: emailDeliveryStatusValues }).notNull(),
    messageId: text("message_id"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_delivery_logs_created_at_idx").on(table.createdAt),
    index("email_delivery_logs_scenario_created_at_idx").on(table.scenario, table.createdAt),
    index("email_delivery_logs_status_idx").on(table.status),
    index("email_delivery_logs_provider_id_idx").on(table.providerId),
    index("email_delivery_logs_source_source_id_created_idx").on(
      table.source,
      table.sourceId,
      table.createdAt,
    ),
  ],
);

/** 来源事件去重；同一来源内的事件 ID 至多投递一次。 */
export const emailDeliveryEvents = pgTable(
  "email_delivery_events",
  {
    id: text("id").primaryKey(),
    source: text("source", { enum: emailDeliverySourceValues }).notNull(),
    sourceId: text("source_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_delivery_events_source_source_id_unique").on(table.source, table.sourceId),
  ],
);

/** 邮件管理源；未实现来源不得启用。 */
export const emailManagementSources = pgTable(
  "email_management_sources",
  {
    id: text("id", { enum: emailManagementSourceValues }).primaryKey(),
    name: text("name").notNull(),
    implemented: boolean("implemented").notNull().default(false),
    enabled: boolean("enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("email_management_sources_enabled_singleton")
      .on(table.enabled)
      .where(sql`${table.enabled} = true`),
    check(
      "email_management_sources_enabled_requires_implemented",
      sql`NOT ${table.enabled} OR ${table.implemented}`,
    ),
  ],
);

/** 邮件发送场景；活动模板在场景行中唯一表达。 */
export const emailScenarios = pgTable(
  "email_scenarios",
  {
    scenarioKey: text("scenario_key", { enum: emailScenarioKeyValues }).primaryKey(),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    activeTemplateId: text("active_template_id").notNull(),
    triggerSupported: boolean("trigger_supported").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("email_scenarios_enabled_idx").on(table.enabled),
    foreignKey({
      columns: [table.activeTemplateId, table.scenarioKey],
      foreignColumns: [emailTemplates.id, emailTemplates.scenario],
      name: "email_scenarios_active_template_scenario_fk",
    }).onDelete("restrict"),
  ],
);

export type NewEmailProvider = typeof emailProviders.$inferInsert;
export type EmailProvider = typeof emailProviders.$inferSelect;
export type NewEmailTemplate = typeof emailTemplates.$inferInsert;
export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type NewEmailDeliveryLog = typeof emailDeliveryLogs.$inferInsert;
export type EmailDeliveryLog = typeof emailDeliveryLogs.$inferSelect;
export type NewAuthEmailEvent = typeof authEmailEvents.$inferInsert;
export type AuthEmailEvent = typeof authEmailEvents.$inferSelect;
export type NewEmailDeliveryEvent = typeof emailDeliveryEvents.$inferInsert;
export type EmailDeliveryEvent = typeof emailDeliveryEvents.$inferSelect;
export type NewEmailManagementSource = typeof emailManagementSources.$inferInsert;
export type EmailManagementSourceRow = typeof emailManagementSources.$inferSelect;
export type NewEmailScenario = typeof emailScenarios.$inferInsert;
export type EmailScenario = typeof emailScenarios.$inferSelect;
