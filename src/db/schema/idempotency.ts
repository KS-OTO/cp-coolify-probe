/**
 * 幂等键表 `idempotency_keys`（C-12；APP `02_设备与邀请.md:256`）。
 *
 * 作用域 = 调用者主体 + 端点 + 键，24h 窗口。同键同体返回首次响应
 * （`replayed=true`），同键异体 409 `EC-98`。
 *
 * @remarks 只缓存**响应体**与业务码；不缓存错误、不缓存令牌（令牌只出现一次
 * 的语义由业务层保证——重放不二次签发）。
 */
import { index, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

/**
 * 幂等键记录。
 */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    /** 记录标识（`idm_` + 26 位 Crockford ULID） */
    id: text("id").notNull(),
    /** 调用者主体（`accountId` 或 `deviceId`） */
    scope: text("scope").notNull(),
    /** 端点标识（`METHOD path` 模板，如 `DELETE /api/v1/devices/{deviceId}`） */
    endpoint: text("endpoint").notNull(),
    /** 端侧幂等键（小写 UUIDv7） */
    key: text("key").notNull(),
    /** 请求体指纹（sha256 hex），用于「同键异体」判定 */
    requestHash: text("request_hash").notNull(),
    /** 业务码（`OK` 等） */
    responseCode: text("response_code"),
    /** 首次响应体；为空表示首个请求仍在进行（并发等待者持锁阻塞） */
    responseBody: jsonb("response_body"),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 过期时间（24h 窗口，过期后可被同键重新占用） */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    // 分区表的主键必须包含分区键（`created_at`），唯一性由 `id` + 分区键共同保证。
    primaryKey({
      name: "idempotency_keys_pkey",
      columns: [table.id, table.createdAt],
    }),
    index("idempotency_keys_scope_endpoint_key_idx").on(table.scope, table.endpoint, table.key),
    index("idempotency_keys_expires_idx").on(table.expiresAt),
  ],
);
