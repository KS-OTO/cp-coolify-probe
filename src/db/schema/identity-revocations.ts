/**
 * 身份撤销短名单（`identity_revocations`）。
 *
 * 用途：封禁/删号后让 APP 业务区在 ≤60s 内拒绝已签发 JWT，而无需每请求读
 * identity 库。auth 进程是唯一写者；业务区后台任务每 30s 增量拉取未过期行
 * 进内存 Set。
 *
 * @remarks
 * - `expires_at` 只用于清理；撤销语义本身是「存在即撤销」。
 * - 删号时 `onDelete: cascade` 会删除行；业务区靠「用户不存在」或 JWT 失效兜底，
 *   因此短名单只承载「用户仍存在但被封禁/强制下线」的场景。
 */
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "@/db/schema/users";

/** 身份撤销行 */
export const identityRevocations = pgTable(
  "identity_revocations",
  {
    /** 用户（`users.id`；主键即一对一） */
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 原因（`banned`/`deleted`/`logout_all`/`admin`） */
    reason: text("reason").notNull(),
    /** 撤销时刻 */
    revokedAt: timestamp("revoked_at", { withTimezone: true }).notNull().defaultNow(),
    /** 过期时刻（清理用；null = 永久直到用户恢复） */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [index("identity_revocations_revoked_at_idx").on(table.revokedAt)],
);

/** 撤销行类型 */
export type IdentityRevocationRow = typeof identityRevocations.$inferSelect;
