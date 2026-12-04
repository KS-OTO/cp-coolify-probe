/**
 * APP 统计同意表（`stats_consents`，C-32/C-44；API-75）。
 *
 * 语义（`D:/GitHub/moatbitx-app/docs/版本管理/v2.0/api_req/04_统计与隐私.md:660-742`）：
 * - **设备级**三态：无行即 `unset`，行内只落 `granted` / `revoked`；
 * - `consent_epoch` 单调：同值重复提交不变，状态切换 +1（端侧据此判断令牌是否过期）；
 * - 政策版本与同意文本版本随授予落库，版本变化后旧同意失效（由查询侧判定）；
 * - 设备删除时级联清理（同意是设备属性，不随账号迁移）。
 */
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";

export const statsConsents = pgTable(
  "stats_consents",
  {
    /** 同意记录标识（`con_` + ULID；端侧只读，用于回执对账） */
    consentId: text("consent_id").notNull().unique(),
    deviceId: text("device_id")
      .primaryKey()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 同意时的账号归属快照（匿名设备为 null；仅用于运营聚合） */
    accountId: text("account_id"),
    /** `granted` / `revoked` */
    state: text("state").notNull(),
    /** 同意纪元（单调递增；状态切换才 +1） */
    consentEpoch: integer("consent_epoch").notNull().default(0),
    /** 授予时端侧上报的政策版本 */
    policyVersion: text("policy_version").notNull(),
    /** 授予时端侧展示的同意文本版本 */
    consentVersion: text("consent_version").notNull(),
    /** 最近一次授予时间 */
    consentedAt: timestamp("consented_at", { withTimezone: true }).notNull().defaultNow(),
    /** 最近一次撤回时间（`granted` 时为 null） */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("stats_consents_account_idx").on(table.accountId)],
);

/** 行类型 */
export type StatsConsent = typeof statsConsents.$inferSelect;
