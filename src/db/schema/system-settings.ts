/**
 * 系统参数表（system_settings 键值对，契约 §12.1 落地表）。
 *
 * v2.1 落地：system.settings.get/update 读写本表；
 * 用于系统级可配置参数（站点名称、维护模式、安全策略等）。
 */
import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { users } from "./users";

/**
 * 系统参数键值表
 */
export const systemSettings = pgTable(
  "system_settings",
  {
    /** 参数键（如 site.name / security.2fa_required） */
    key: text("key").notNull(),
    /** 参数值（JSON 字符串，读取时按需解析） */
    value: text("value").notNull(),
    /** 最后更新人（管理员） */
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
    /** 最后更新时间 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("system_settings_key_idx").on(table.key)],
);

/** systemSettings 表单行类型 */
export type SystemSettingsRow = typeof systemSettings.$inferSelect;
/** systemSettings 插入行类型 */
export type SystemSettingsInsert = typeof systemSettings.$inferInsert;
