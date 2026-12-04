/**
 * 用户管理读模型（`user_admin_index`）。
 *
 * 定位：后台「用户与组织 → 用户」列表的聚合承载面。业务表（设备/策略/同意）
 * 的写路径由数据库触发器维护本表；身份字段（名称/邮箱/角色/状态/最近认证）
 * 仍从 `users` 读取。这样列表的筛选/排序/精确计数不依赖跨表 EXISTS 的计划稳定性，
 * 也避免每请求聚合。
 *
 * @remarks
 * - 本表**不含** `last_auth_at`：唯一真相在 `users.last_auth_at`，避免第二写点。
 * - `has_app` 是 `identityKind().app` 的唯一来源，由触发器按
 *   devices / device_account_links / rule_sets / rule_files 任一存在计算（不限状态）。
 * - 行只由 `users` INSERT 触发器创建；业务写路径只 UPDATE，不 INSERT/ON CONFLICT。
 * - Tier 2（身份/业务分集群）时，身份侧行创建改为 auth 进程事件/outbox。
 */
import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "@/db/schema/users";

/** 用户管理聚合投影 */
export const userAdminIndex = pgTable(
  "user_admin_index",
  {
    /** 归属用户（`users.id`；主键即一对一） */
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 是否存在任一 APP 业务痕迹（设备/关联/策略/规则文件，不限状态） */
    hasApp: boolean("has_app").notNull().default(false),
    /** 活跃设备数（`status='active'`） */
    activeDevices: integer("active_devices").notNull().default(0),
    /** 未移除设备数 */
    totalDevices: integer("total_devices").notNull().default(0),
    /** 最早建档的防护配置（账号下仅一条 active；归档后仍保留展示） */
    policyId: text("policy_id"),
    /** 防护配置状态（`active`/`archived`） */
    policyStatus: text("policy_status"),
    /** 已授权设备数 */
    consentGranted: integer("consent_granted").notNull().default(0),
    /** 已撤回设备数 */
    consentRevoked: integer("consent_revoked").notNull().default(0),
    /** 未表态设备数（= totalDevices - granted - revoked） */
    consentUnset: integer("consent_unset").notNull().default(0),
    /** 最近重算时间 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("user_admin_index_has_app_idx").on(table.hasApp),
    index("user_admin_index_policy_status_idx").on(table.policyStatus),
    index("user_admin_index_active_devices_idx").on(table.activeDevices),
    index("user_admin_index_updated_at_idx").on(table.updatedAt),
  ],
);

/** 投影行类型 */
export type UserAdminIndexRow = typeof userAdminIndex.$inferSelect;
