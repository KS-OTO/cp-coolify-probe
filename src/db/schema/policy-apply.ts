import { sql } from "drizzle-orm";

/**
 * 策略应用回执（`policy_apply_records`，APP API-69 的服务端状态）。
 *
 * 语义边界（`api_req/03_防护方案与策略对象.md:792-839`）：
 * - 只记录端侧应用结果，**不触发服务端回滚、不改策略对象、不改 `policyRevision`**；
 * - 每设备每 `policyRevision` 一条最新结果，后到覆盖前值（`replayed=true`）；
 * - 不存规则内容、错误堆栈、域名，`error_code` 只存本套 EC 或客户端本地码；
 * - 保留 7 天由定时任务清理（本表不加分区，量级 = 设备数 × 版本数）。
 */
import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";
import { ruleSets } from "@/db/schema/policies";

/** `result` 四态（AP-38：互不替代，均为合法枚举） */
export const POLICY_APPLY_RESULTS = ["applied", "rejected", "failed", "rolled_back"] as const;

/** `result` 类型 */
export type PolicyApplyResult = (typeof POLICY_APPLY_RESULTS)[number];

/** 策略应用回执 */
export const policyApplyRecords = pgTable(
  "policy_apply_records",
  {
    /** 内部主键（`par_` + 26 位 Crockford ULID） */
    id: text("id").primaryKey(),
    /** 上报设备（`devices.device_id`） */
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 所属方案（`rule_sets.policy_id`） */
    policyId: text("policy_id")
      .notNull()
      .references(() => ruleSets.policyId, { onDelete: "cascade" }),
    /** 端侧应用的策略版本 */
    revision: integer("revision").notNull(),
    /** 端侧应用的 `ETag`（与 `revision` 匹配校验） */
    etag: text("etag").notNull(),
    /** 四态结果（`POLICY_APPLY_RESULTS`） */
    result: text("result").notNull(),
    /** 失败/拒绝/回滚的原因码（`applied` 时为空） */
    errorCode: text("error_code"),
    /** 端侧应用时刻 */
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull(),
    /** 端侧应用耗时（毫秒，0~120000） */
    durationMs: integer("duration_ms").notNull(),
    /** 端侧冲突计数（≥0） */
    conflictCount: integer("conflict_count").notNull(),
    /** 首次上报时刻 */
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
    /** 最后一次覆盖时刻 */
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (table) => [
    uniqueIndex("policy_apply_records_device_revision_uidx").on(
      table.deviceId,
      table.policyId,
      table.revision,
    ),
    index("policy_apply_records_policy_idx").on(table.policyId),
  ],
);
