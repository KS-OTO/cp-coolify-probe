/**
 * APP 旧 ULID 账号 → `users.id` 兜底映射。
 *
 * 仅在身份收敛迁移（cp#181）期间由 `0046_identity_rekey` 回填；保留它是为了
 * 让旧 `/admin/app-accounts/<ULID>` 深链仍能解析到统一用户详情。
 */
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "@/db/schema/users";

/** 旧 APP 账号映射行 */
export const appAccountLegacyIds = pgTable(
  "app_account_legacy_ids",
  {
    /** 旧 `app_accounts.account_id`（ULID） */
    oldAccountId: text("old_account_id").primaryKey(),
    /** 统一用户 ID（`users.id`） */
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 回填时刻 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("app_account_legacy_ids_user_id_idx").on(table.userId)],
);

/** 映射行类型 */
export type AppAccountLegacyIdRow = typeof appAccountLegacyIds.$inferSelect;
