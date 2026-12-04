/**
 * 短信供应商配置表（Phase 5：手机号绑定 + 阿里云短信通道）。
 *
 * - 密钥列（`secret_encrypted`）只存 AES-256-GCM 密文，明文永不回传管理端
 * - `enabled` 全局唯一（部分唯一索引）：同一时刻至多一条生效通道，发送侧单点读取
 * - 场景白名单（`scenario`）与业务发送场景一一对应：login / verify / change-phone / reset
 * - 未落库任何手机号或验证码：验证码由 better-auth `verification` 表持有
 *
 * @remarks 迁移由主代理统一生成（本文件不写 SQL）；列/索引变更须与迁移成对演进。
 */
import { sql } from "drizzle-orm";

import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** 支持的短信通道标识（当前仅阿里云；扩展需同步签名实现与迁移 CHECK） */
export const smsProviderCodeValues = ["aliyun"] as const;
export type SmsProviderCode = (typeof smsProviderCodeValues)[number];

/** 短信业务场景白名单（发送侧只接受这四个值） */
export const smsScenarioValues = ["login", "verify", "change-phone", "reset"] as const;
export type SmsScenario = (typeof smsScenarioValues)[number];

/** 鉴权方式白名单（阿里云 AccessKey 对） */
export const smsAuthTypeValues = ["access_key"] as const;
export type SmsAuthType = (typeof smsAuthTypeValues)[number];

/** 请求方法白名单（RPC 风格端点仅 POST/GET） */
export const smsMethodValues = ["POST", "GET"] as const;
export type SmsMethod = (typeof smsMethodValues)[number];

/** 场景 CHECK 子句的 SQL 片段（与 smsScenarioValues 同源，避免第二份白名单） */
const scenarioInList = sql.join(
  smsScenarioValues.map((scenario) => sql.raw(`'${scenario}'`)),
  sql`, `,
);

/**
 * 短信供应商表
 *
 * `priority` 仅用于列表排序（数值越小越靠前）；生效通道由 `enabled` 唯一索引决定，
 * 不存在「多通道按优先级自动降级」的隐式行为（降级策略需显式设计，见代码注释）。
 */
export const smsProviders = pgTable(
  "sms_providers",
  {
    id: text("id").primaryKey(),
    /** 通道标识（aliyun） */
    code: text("code", { enum: smsProviderCodeValues }).notNull().default("aliyun"),
    /** 展示名（管理端可读，如「阿里云-社区守望」） */
    name: text("name").notNull(),
    /** 是否生效（全局唯一；true 至多一行） */
    enabled: boolean("enabled").notNull().default(false),
    /** API 端点主机名（不含协议；强制 https，见发送器） */
    endpoint: text("endpoint").notNull().default("dysmsapi.aliyuncs.com"),
    /** 请求方法（RPC 风格默认 POST） */
    method: text("method", { enum: smsMethodValues }).notNull().default("POST"),
    /** 鉴权方式（access_key） */
    authType: text("auth_type", { enum: smsAuthTypeValues }).notNull().default("access_key"),
    /** AccessKey ID（可回传管理端；密钥仅密文） */
    accessKeyId: text("access_key_id").notNull(),
    /** AccessKey Secret 密文（AES-256-GCM，context=sms-provider:<id>:secret） */
    secretEncrypted: text("secret_encrypted").notNull(),
    /** 短信签名（阿里云控制台审核通过的签名） */
    signName: text("sign_name").notNull(),
    /** 模板 CODE（如 SMS_232964349） */
    templateCode: text("template_code").notNull(),
    /** 首选业务场景（白名单值；发送侧仍按请求场景校验） */
    scenario: text("scenario", { enum: smsScenarioValues }).notNull().default("verify"),
    /** 列表排序权重（越小越靠前） */
    priority: integer("priority").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sms_providers_enabled_singleton")
      .on(table.enabled)
      .where(sql`${table.enabled} = true`),
    index("sms_providers_priority_idx").on(table.priority),
    check("sms_providers_scenario_allowed", sql`${table.scenario} IN (${scenarioInList})`),
    check("sms_providers_name_length", sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    check("sms_providers_endpoint_length", sql`char_length(${table.endpoint}) BETWEEN 1 AND 253`),
    check("sms_providers_sign_name_length", sql`char_length(${table.signName}) BETWEEN 1 AND 100`),
    check(
      "sms_providers_template_code_length",
      sql`char_length(${table.templateCode}) BETWEEN 1 AND 100`,
    ),
    check(
      "sms_providers_access_key_id_length",
      sql`char_length(${table.accessKeyId}) BETWEEN 1 AND 128`,
    ),
    check(
      "sms_providers_secret_ciphertext_length",
      sql`char_length(${table.secretEncrypted}) BETWEEN 1 AND 4096`,
    ),
    check("sms_providers_priority_range", sql`${table.priority} BETWEEN 0 AND 10000`),
  ],
);

/** smsProviders 查询行类型 */
export type SmsProviderRow = typeof smsProviders.$inferSelect;
/** smsProviders 插入行类型 */
export type NewSmsProvider = typeof smsProviders.$inferInsert;
