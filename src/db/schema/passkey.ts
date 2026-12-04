/**
 * better-auth passkey 插件表（WebAuthn 凭据）。
 *
 * 字段逐字对齐官方 `@better-auth/passkey` schema；`credentialID` 为 Base64URL
 * 凭据 ID，`userId` 外键级联删除。
 */
import { boolean, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "./users";

/** WebAuthn 通行密钥 */
export const passkeyTable = pgTable(
  "passkey",
  {
    /** 记录 ID（官方 generateId） */
    id: text("id").primaryKey(),
    /** 用户可读名称（可空） */
    name: text("name"),
    /** COSE 公钥（Base64URL） */
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** WebAuthn 凭据 ID（Base64URL） */
    credentialID: text("credential_id").notNull(),
    /** 签名计数器 */
    counter: integer("counter").notNull().default(0),
    /** singleDevice / multiDevice */
    deviceType: text("device_type").notNull(),
    /** 是否可同步备份 */
    backedUp: boolean("backed_up").notNull().default(false),
    /** 传输方式（逗号连接） */
    transports: text("transports"),
    /** 认证器 AAGUID（可空） */
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("passkey_user_id_idx").on(table.userId),
    index("passkey_credential_id_idx").on(table.credentialID),
  ],
);

/** 通行密钥行类型 */
export type PasskeyRow = typeof passkeyTable.$inferSelect;
