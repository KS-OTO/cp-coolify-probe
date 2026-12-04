/**
 * 计费域 Schema（`subscription` / `payment_event` / `entitlement_projection`）。
 *
 * 边界（ADR-0003 D4/D5/D6、cp#181 P3）：
 * - 业务与订阅唯一外键 = `users.id`；禁止以外部 IdP `sub` 作外键。
 * - billing 与 identity 同集群异 schema；`billing` worker 单活消费 webhook。
 * - `payment_event(provider, provider_event_id)` 唯一，webhook 幂等。
 * - 权益由订阅派生，投影表供业务区就近只读；`resolveEntitlementTier` 是唯一读入口。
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

import { users } from "@/db/schema/users";

/** 订阅状态（文本枚举，避免 pgEnum 演进成本） */
export const SUBSCRIPTION_STATUSES = ["active", "past_due", "canceled", "expired"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** 订阅表 */
export const subscriptions = pgTable(
  "subscription",
  {
    /** 订阅标识（`sub_` + ULID） */
    id: text("id").primaryKey(),
    /** 唯一用户外键（`users.id`） */
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 档位（`free`/`plus`/`pro`；与权益常量同源） */
    tier: text("tier").notNull().default("free"),
    /** 状态 */
    status: text("status").notNull().default("active"),
    /** 当前周期起止 */
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    /** 支付供应商（`stripe`/`paddle`/`iap`/`play`） */
    provider: text("provider").notNull(),
    /** 供应商侧订阅 ID（对账幂等） */
    providerSubscriptionId: text("provider_subscription_id").notNull(),
    /** 周期末取消 */
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subscription_provider_subscription_uidx").on(
      table.provider,
      table.providerSubscriptionId,
    ),
    index("subscription_user_status_idx").on(table.userId, table.status),
    uniqueIndex("subscription_user_active_uidx")
      .on(table.userId)
      .where(sql`${table.status} IN ('active','past_due')`),
  ],
);

/** 支付事件表（webhook 幂等与对账） */
export const paymentEvents = pgTable(
  "payment_event",
  {
    /** 事件标识（`pev_` + ULID） */
    id: text("id").primaryKey(),
    /** 归属用户（对账留痕优先于级联删除） */
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    /** 供应商 */
    provider: text("provider").notNull(),
    /** 供应商事件 ID（唯一，重放幂等） */
    providerEventId: text("provider_event_id").notNull(),
    /** 事件类型（`invoice.paid` 等，原样保留） */
    type: text("type").notNull(),
    /** 金额（最小货币单位） */
    amount: integer("amount").notNull().default(0),
    /** 货币（ISO 4217） */
    currency: text("currency").notNull().default("USD"),
    /** 事件发生时刻 */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    /** 原始载荷（排障/对账；不含密钥） */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_event_provider_event_uidx").on(table.provider, table.providerEventId),
    index("payment_event_user_occurred_idx").on(table.userId, table.occurredAt),
  ],
);

/** 权益投影（由订阅派生，业务区只读） */
export const entitlementProjection = pgTable(
  "entitlement_projection",
  {
    /** 用户（一对一） */
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 档位 */
    tier: text("tier").notNull().default("free"),
    /** 来源（`subscription`/`manual`/`default`） */
    source: text("source").notNull().default("default"),
    /** 有效期（null = 长期） */
    validUntil: timestamp("valid_until", { withTimezone: true }),
    /** 投影版本（单调递增，便于缓存失效） */
    revision: integer("revision").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("entitlement_projection_tier_idx").on(table.tier)],
);

/** 订阅行类型 */
export type SubscriptionRow = typeof subscriptions.$inferSelect;
/** 支付事件行类型 */
export type PaymentEventRow = typeof paymentEvents.$inferSelect;
/** 权益投影行类型 */
export type EntitlementProjectionRow = typeof entitlementProjection.$inferSelect;

/** 取消任务状态（文本枚举） */
export const SUBSCRIPTION_CANCEL_JOB_STATUSES = [
  "pending",
  "processing",
  "succeeded",
  "manual_review",
  "failed",
] as const;
export type SubscriptionCancelJobStatus = (typeof SUBSCRIPTION_CANCEL_JOB_STATUSES)[number];

/**
 * 订阅取消 outbox（删号/管理取消后异步通知 PSP）。
 *
 * - 与业务库同事务写入，worker 以 `FOR UPDATE SKIP LOCKED` 单活消费。
 * - 应用商店订阅（Apple/Google）不可由服务端取消 → `manual_review`。
 */
export const subscriptionCancelJobs = pgTable(
  "subscription_cancel_job",
  {
    /** 任务 ID（`scj_` + ULID） */
    id: text("id").primaryKey(),
    /** 订阅（级联删除） */
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    /** 支付供应商 */
    provider: text("provider").notNull(),
    /** 供应商订阅 ID */
    providerSubscriptionId: text("provider_subscription_id").notNull(),
    /** 任务状态 */
    status: text("status").notNull().default("pending"),
    /** 已尝试次数 */
    attempts: integer("attempts").notNull().default(0),
    /** 下次尝试时刻（指数退避） */
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** 最近错误（脱敏，不含密钥） */
    lastError: text("last_error"),
    /** 处理 worker 标识（排障） */
    claimedBy: text("claimed_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subscription_cancel_job_subscription_uidx")
      .on(table.subscriptionId)
      .where(sql`${table.status} IN ('pending','processing')`),
    index("subscription_cancel_job_due_idx").on(table.status, table.nextAttemptAt),
  ],
);

/** 取消任务行类型 */
export type SubscriptionCancelJobRow = typeof subscriptionCancelJobs.$inferSelect;
