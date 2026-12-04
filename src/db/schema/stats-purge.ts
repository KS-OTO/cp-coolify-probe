/**
 * 删除聚合桶任务表（`stats_purge_jobs`，API-74）。
 *
 * @remarks 语义（`api_req/04_统计与隐私.md:549-660`）：
 * - 幂等键 `accountId+scope+deviceId+day`，窗口 24 h；重复调用返回同一 `purgeJobId` 与
 *   同一 `effectiveAt`，并把 `alreadyPurged` 置 `true`；
 * - 删除**同步执行**（数据量小：30 天 × 288 桶/设备），但 `effectiveAt` 保留可见性窗口：
 *   窗口内的查询与上传按契约回 `409 EC-78` + `purgeEta`，窗口后自然为空；
 * - `day` 为 `null` 表示删除全部保留期；`deviceId` 为 `null` 表示账号级（`scope=account`）。
 */
import { sql } from "drizzle-orm";

import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";
import { users } from "@/db/schema/users";

export const statsPurgeJobs = pgTable(
  "stats_purge_jobs",
  {
    /** 任务标识（`purge_` + ULID） */
    purgeJobId: text("purge_job_id").primaryKey(),
    /** 幂等归属键：账号级 `acct:<accountId>`，匿名设备 `dev:<deviceId>` */
    ownerKey: text("owner_key").notNull(),
    /** 归属账号（匿名设备删除为 null） */
    accountId: text("account_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    /** 删除范围（`device` / `account`） */
    scope: text("scope").notNull(),
    /** 目标设备（账号级为 null） */
    deviceId: text("device_id").references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 客户端日（`YYYY-MM-DD`；null 表示全部保留期） */
    day: text("day"),
    /** 解释 `day` 的时区偏移（分钟） */
    tzOffsetMinutes: integer("tz_offset_minutes"),
    /** 任务状态（`completed` / `failed`） */
    status: text("status").notNull().default("completed"),
    /** 删除或计划删除的行数 */
    deletedBuckets: integer("deleted_buckets").notNull().default(0),
    /** 生效时刻（此前的查询与上传回 409） */
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    /** 创建时刻 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 更新时刻 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stats_purge_jobs_scope_uidx").using(
      "btree",
      sql`${table.ownerKey}`,
      sql`${table.scope}`,
      sql`coalesce(${table.deviceId}, '')`,
      sql`coalesce(${table.day}, '')`,
    ),
    index("stats_purge_jobs_account_idx").on(table.accountId, table.effectiveAt),
    index("stats_purge_jobs_device_idx").on(table.deviceId),
  ],
);

/** 删除任务行 */
export type StatsPurgeJobRow = typeof statsPurgeJobs.$inferSelect;
