import { sql } from "drizzle-orm";

/**
 * 防护方案（`rule_sets`，APP API-57/58/11 的服务端状态）。
 *
 * 语义边界（`docs/requirements/app-v2-api-integration-plan.md` C-22/C-23）：
 * - 一账号 MVP 上限 1 个「非归档」方案，由**部分唯一索引**保证并发下也不会出现第 2 个；
 * - `policyRevision` 单调递增，只在**策略对象**（名称、源选择、网络策略）变更时 +1；
 * - `entriesRevision` 与 `policyRevision` **各自独立演进**（C-23），条目写入不动前者。
 *
 * @remarks
 * 规则正文不在 CP：本表只存策略对象（选择与引用），不存任何 pattern 或规则文件。
 */
import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { users } from "@/db/schema/users";

/** 防护方案（原文档称「规则集 / ruleSet」） */
export const ruleSets = pgTable(
  "rule_sets",
  {
    /** 对外标识（`pp_` + 26 位 Crockford ULID） */
    policyId: text("policy_id").primaryKey(),
    /** 归属账号（`users.id`） */
    accountId: text("account_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 展示名（1~30 字符，去首尾空白后非空） */
    name: text("name").notNull(),
    /** `active` / `archived`（归档集只读） */
    status: text("status").notNull().default("active"),
    /** 策略对象版本（单调递增，改名/源选择/网络策略变更 +1） */
    policyRevision: integer("policy_revision").notNull().default(1),
    /** 条目版本（自建条目写入 +1，与 `policyRevision` 独立） */
    entriesRevision: integer("entries_revision").notNull().default(0),
    /** 网络策略版本（API-49 写入 +1） */
    networkPolicyRevision: integer("network_policy_revision").notNull().default(1),
    /** 合并规范版本（APP 侧按此选择合并算法） */
    mergeSpecVersion: text("merge_spec_version").notNull().default("1"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // 一账号最多 1 个非归档方案：并发创建由数据库兜底（EC-72）
    uniqueIndex("rule_sets_account_active_uidx")
      .on(table.accountId)
      .where(sql`${table.status} = 'active'`),
    index("rule_sets_account_idx").on(table.accountId, table.createdAt),
  ],
);
