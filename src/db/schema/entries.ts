/**
 * 规则条目（`rule_entries`，APP API-19/20/21/22）。
 *
 * 语义（`D:/GitHub/moatbitx-app/docs/版本管理/v2.0/api_req/03_防护方案与策略对象.md:109-147`）：
 * - **同集唯一**：同 `policyId + kind + entryType + pattern` 只有一条活跃行（部分唯一索引兜底）；
 * - **墓碑**：删除只置 `deleted_at`，90 天内重建复用同一行（§1.5 步骤 9），不占额度、不进列表；
 * - **来源条目只读**：`origin=source` 的行由来源写入，用户接口不得改删；
 * - 条目写入只推进 `rule_sets.entries_revision`，不动 `policy_revision`（C-23）。
 */
import { sql } from "drizzle-orm";

import { boolean, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { ruleSets } from "@/db/schema/policies";

/** 规则条目 */
export const ruleEntries = pgTable(
  "rule_entries",
  {
    /** 对外标识（`rle_` + 26 位 Crockford ULID，墓碑期内保持不变） */
    entryId: text("entry_id").primaryKey(),
    /** 所属方案 */
    policyId: text("policy_id")
      .notNull()
      .references(() => ruleSets.policyId, { onDelete: "cascade" }),
    /** `blacklist` / `whitelist` */
    kind: text("kind").notNull(),
    /** `domain` / `wildcard` / `regex` / `adblock` */
    entryType: text("entry_type").notNull(),
    /** 规范化后的 pattern（唯一键与匹配都基于此列） */
    pattern: text("pattern").notNull(),
    /** 客户端原始输入（原样回显，不做二次规范化） */
    rawPattern: text("raw_pattern").notNull(),
    /** `user` / `source` */
    origin: text("origin").notNull().default("user"),
    /** 来源条目所属来源（`origin=user` 时为 null） */
    sourceId: text("source_id"),
    note: text("note"),
    category: text("category"),
    enabled: boolean("enabled").notNull().default(true),
    /** 软删时间（墓碑 90 天；非空即对用户不可见） */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rule_entries_active_key_uidx")
      .on(table.policyId, table.kind, table.entryType, table.pattern)
      .where(sql`${table.deletedAt} is null`),
    index("rule_entries_policy_page_idx").on(table.policyId, table.updatedAt, table.entryId),
    index("rule_entries_tombstone_idx").on(table.policyId, table.deletedAt),
  ],
);

/** 行类型 */
export type RuleEntry = typeof ruleEntries.$inferSelect;
