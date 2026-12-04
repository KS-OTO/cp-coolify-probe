import { sql } from "drizzle-orm";

/**
 * APP 设备域表：`devices` / `device_sessions` / `device_account_links`。
 *
 * 定位（`tasks/plan.md` P1-01、`docs/requirements/app-v2-api-integration-plan.md`
 * §7.5）：设备是**独立主体**，可先于账号存在（匿名登记 T-05a → 登录后 claim），
 * 一台设备同一时刻只服务一个账号（`device_account_links` 保留历史）。
 *
 * @remarks 安全红线：
 * - `device_sessions` 只存 `token_hash`（sha256 hex），**不存** 明文令牌；
 *   明文只在签发响应里出现一次（`dst_` + base64url，256 bit）。
 * - 设备令牌是不透明串，不是 JWT —— 撤销即时生效，无需 `jti` 黑名单与 JWKS 轮换。
 * - `devices.public_key_spki` 为 `deviceProof` 验签公钥（端侧私钥不出安全区）。
 */
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { users } from "@/db/schema/users";

/** 设备类型白名单（APP 上报；旧客户端可空） */
export const DEVICE_TYPE_VALUES = ["phone", "tablet", "tv", "desktop", "other"] as const;
/** 设备类型 */
export type DeviceType = (typeof DEVICE_TYPE_VALUES)[number];

/**
 * 设备台账。
 */
export const devices = pgTable(
  "devices",
  {
    /** 设备标识（`dev_` + 26 位 Crockford ULID） */
    deviceId: text("device_id").primaryKey(),
    /** 归属账号；匿名登记阶段为 null，claim 后写入 */
    accountId: text("account_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** 端侧可读名称（1~32 码点） */
    name: text("name").notNull(),
    /** 平台（`android`/`ios`/`ohos`/`windows`/`macos`/`linux`） */
    platform: text("platform").notNull(),
    /** 最近上报的 APP 版本 */
    appVersion: text("app_version"),
    /** 设备型号（端侧上报；旧客户端可空，1~100 字符） */
    deviceModel: text("device_model"),
    /** 设备类型（phone/tablet/tv/desktop/other；旧客户端可空） */
    deviceType: text("device_type", { enum: DEVICE_TYPE_VALUES }),
    /** `master` / `member` */
    role: text("role").notNull().default("member"),
    /** `active` / `suspended` / `removed` */
    status: text("status").notNull().default("active"),
    /** deviceProof 验签公钥（SPKI base64，TOFU 登记） */
    publicKeySpki: text("public_key_spki"),
    /** 暂停自救码哈希（sha256 hex，24h 有效，一次性） */
    resumeCodeHash: text("resume_code_hash"),
    /** 自救码过期时间 */
    resumeCodeExpiresAt: timestamp("resume_code_expires_at", { withTimezone: true }),
    /** 最近心跳（每次写，仅用于在线判定与调试） */
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    /** 最近活跃（24h 节流写，列表排序与清理依据） */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    /** 占位额度（suspend 仍占位，remove 释放） */
    slotHeld: boolean("slot_held").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("devices_account_idx").on(table.accountId, table.status),
    index("devices_last_seen_idx").on(table.lastSeenAt),
    index("devices_type_idx").on(table.deviceType),
    check(
      "devices_type_allowed",
      sql`${table.deviceType} IS NULL OR ${table.deviceType} IN ('phone','tablet','tv','desktop','other')`,
    ),
    uniqueIndex("devices_resume_code_uidx").on(table.resumeCodeHash),
  ],
);

/**
 * 设备会话（不透明令牌）。
 */
export const deviceSessions = pgTable(
  "device_sessions",
  {
    /** 令牌 sha256（hex 64），主键即查询键 */
    tokenHash: text("token_hash").primaryKey(),
    /** 所属设备 */
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 签发时的账号快照（设备换绑后旧令牌立即失效） */
    accountId: text("account_id"),
    /** 统计同意纪元（与 `consent_records` 同步单调递增） */
    consentEpoch: integer("consent_epoch").notNull().default(0),
    /** 签发时间 */
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    /** 滑动过期（90 天；每次使用后按 24h 粒度推进） */
    slidingExpiresAt: timestamp("sliding_expires_at", { withTimezone: true }).notNull(),
    /** 最近使用（24h 节流写） */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    /** 吊销时间（非空即失效） */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** 吊销原因（`rotated`/`suspend`/`remove`/`logout`/`consent`） */
    revokedReason: text("revoked_reason"),
  },
  (table) => [
    index("device_sessions_device_idx").on(table.deviceId, table.revokedAt),
    uniqueIndex("device_sessions_active_uidx")
      .on(table.deviceId)
      .where(sql`${table.revokedAt} IS NULL`),
  ],
);

/**
 * 设备 ↔ 账号关联历史（一台设备同一时刻只有一条 `active`）。
 */
export const deviceAccountLinks = pgTable(
  "device_account_links",
  {
    /** 关联标识（`link_` + ULID） */
    linkId: text("link_id").primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** `active` / `left` / `removed` */
    status: text("status").notNull().default("active"),
    /** 加入方式（`claim`/`invite`/`register`） */
    joinedVia: text("joined_via").notNull().default("claim"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    index("device_account_links_device_idx").on(table.deviceId, table.status),
    index("device_account_links_account_idx").on(table.accountId, table.status),
    // 一设备仅一条 active 关联（P1-7）：`ended_at IS NULL` 的部分唯一索引。
    // 关闭关联（leave/remove）必写 `ended_at`（见 `src/data/devices.ts` 的
    // `closeAccountLink`），故「未结束」与 `status = 'active'` 等价；
    // 历史行（已写 ended_at）不参与唯一性，保留完整关联史。
    uniqueIndex("device_account_links_active_device_uq")
      .on(table.deviceId)
      .where(sql`${table.endedAt} is null`),
  ],
);
