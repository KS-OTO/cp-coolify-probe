/**
 * twoFactor 表（better-auth twoFactor 插件要求，契约 §5.10）。
 *
 * 字段与 better-auth 1.7 `twoFactorTableFields` 严格对齐：
 * secret（TOTP 密钥）/ backupCodes（恢复码）/ verified / failedVerificationCount /
 * lockedUntil（1.7 账户锁定）。
 */
import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "./users";

export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    /** TOTP 密钥（加密存储） */
    secret: text("secret").notNull(),
    /** 恢复码（加密存储） */
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (table) => [index().on(table.userId), index().on(table.secret)],
);
