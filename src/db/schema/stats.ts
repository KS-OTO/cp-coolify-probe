/**
 * APP 聚合统计周期表（`stats_periods`，APP API-72）。
 *
 * 语义（`D:/GitHub/moatbitx-app/docs/版本管理/v2.0/api_req/04_统计与隐私.md:253-420`）：
 * - **一个周期一行**：`(device_id, period_start)` 主键，同键覆盖写、不累加（V-72-21 / §3.9）；
 * - 只存聚合计数：24 槽直方图、五段维度、Top3000 域名/IP 与其计数，**不存**原始日志、
 *   逐条明细、客户端地址（禁止字段命中即整包拒绝，见 `stats-policy.ts`）；
 * - 保留 30 天（`stats_retention_days`），更早的周期拒不接收（`EC-77`），由删除链清理；
 * - 设备删除时级联清理；`account_id` 是上传时的归属快照，用于账号维度聚合查询。
 *
 * 体积：单行可含 3000 域名 + 3000 IP 的 JSONB，PG 自动 TOAST 外置，
 * 因此**不做** 16 KiB 单行上限（CP 旧计划里的该断言来自已废弃的 K 冻结模型）。
 */
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  boolean,
  primaryKey,
} from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";
import type { DomainCount, Dimensions, IpCount } from "@/lib/contract/stats-aggregate";

export const statsPeriods = pgTable(
  "stats_periods",
  {
    /** 设备标识（上传令牌的 `deviceId`，不接受载荷指定） */
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 周期起点（整 5 分钟对齐，UTC） */
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    /** 上传时的账号归属快照（匿名设备为 null） */
    accountId: text("account_id"),
    /** 周期终点（右开） */
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    /** 桶宽（恒 5） */
    bucketMinutes: integer("bucket_minutes").notNull().default(5),
    /** 设备时区偏移（分钟） */
    tzOffsetMinutes: integer("tz_offset_minutes").notNull(),
    /** 周期查询总数 */
    totalQueries: integer("total_queries").notNull(),
    /** 24 槽直方图（槽宽 = 周期长度/24） */
    p50Hist: jsonb("p50_hist").$type<number[]>().notNull(),
    /** 五段维度 */
    dimensions: jsonb("dimensions").$type<Dimensions>().notNull(),
    /** 协议占比 */
    protocolShare: jsonb("protocol_share").$type<{ system: number; encrypted: number }>().notNull(),
    /** Top 域名（≤3000） */
    topDomains: jsonb("top_domains").$type<DomainCount[]>().notNull(),
    /** Top IP（≤3000） */
    topIps: jsonb("top_ips").$type<IpCount[]>().notNull(),
    /** 域名是否被截断 */
    truncatedDomains: boolean("truncated_domains").notNull().default(false),
    /** IP 是否被截断 */
    truncatedIps: boolean("truncated_ips").notNull().default(false),
    /** 请求体字节数（可观测；不参与计算） */
    payloadBytes: integer("payload_bytes").notNull(),
    /** 上传时冻结的匿名门槛版本（恒 3） */
    kAnonymity: integer("k_anonymity").notNull().default(3),
    /** 首次写入时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 最近覆盖时间 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.periodStart], name: "stats_periods_pk" }),
    index("stats_periods_account_start_idx").on(table.accountId, table.periodStart),
    index("stats_periods_start_idx").on(table.periodStart),
  ],
);
