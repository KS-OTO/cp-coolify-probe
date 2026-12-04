/**
 * 运行时开关表（`feature_flags`）。
 *
 * 定位（`tasks/plan.md` P1-01、C-21）：`bootstrap` / 心跳下发的 `featureFlags`
 * 必须有真源，否则就是「假接口」——审查 C-21 指出此前只在文档里承诺、库里没有。
 *
 * @remarks 取值一律为 JSON（布尔/数字/字符串数组皆可），消费方按 key 读并自带
 * 默认值；缺 key 时**不得**视为关闭（除显式声明 `defaultOff` 的开关）。
 */
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * 开关定义与当前值。
 */
export const featureFlags = pgTable("feature_flags", {
  /** 开关键（点分小写，如 `stats.uplinkEnabled`） */
  key: text("key").primaryKey(),
  /** 当前值（JSON） */
  value: jsonb("value").notNull(),
  /** 人类可读说明（运营后台展示） */
  description: text("description"),
  /** 缺省值语义（`on`/`off`），用于端侧缺 key 兜底 */
  fallback: text("fallback").notNull().default("off"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** 最近修改者（管理员 `users.id`） */
  updatedBy: text("updated_by"),
});
