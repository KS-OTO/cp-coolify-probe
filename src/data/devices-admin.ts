/**
 * 设备管理面数据访问（A13 设备成员 tab / A15 设备台账共用）。
 *
 * 读写面（`docs/requirements/v2.0/后台-APP业务域-页面设计.md` §3.3/§3.5）：
 * - 读：按账号列出未移除设备（keyset `last_seen_at DESC, device_id DESC`）；
 * - 写：解绑（`device_account_links.status = 'left'` + 释放 `slot_held`）、
 *   强制下线（吊销设备会话 + 清自救码）。
 *
 * 不展示：`public_key_spki`、`resume_code_hash`、`token_hash`（凭据类字段不出后台）。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { encodeCursor, tryDecodeCursor } from "@/lib/cursor";
import { toIsoTimestamp } from "@/lib/timestamp";

/** 本模块使用的最小查询客户端接口（`db` 与事务皆满足）。 */
export interface DevicesAdminQueryClient {
  /** 执行原生 SQL（drizzle `db.execute` 契约：返回行数组） */
  execute: (query: SQL) => Promise<unknown>;
}

/** 设备行（设备成员 tab / A15 台账列）。 */
export interface AdminDeviceRow {
  /** 设备 ID（`dev_` 前缀） */
  deviceId: string;
  /** 端侧可读名称 */
  name: string;
  /** 平台枚举 */
  platform: string;
  /** 最近上报的 APP 版本 */
  appVersion: string | null;
  /** 设备型号 */
  deviceModel?: string | null;
  /** 设备类型 */
  deviceType?: "phone" | "tablet" | "tv" | "desktop" | "other" | null;
  /** `master` / `member` */
  role: string;
  /** `active` / `suspended`（本列表不含 removed） */
  status: string;
  /** 最近心跳（在线判定用） */
  lastHeartbeatAt: string | null;
  /** 最近活跃（排序键，ISO 8601） */
  lastSeenAt: string | null;
  /** 加入方式 `claim` / `invite` / `register` */
  joinedVia: string | null;
  /** 建立关联时间 */
  joinedAt: string | null;
  /** 解除关联时间（当前 `left` 历史行有值，ISO 8601） */
  endedAt: string | null;
  /** 是否占位额度 */
  slotHeld: boolean;
}

/**
 * 归一设备行时间戳（`postgres.js` 简单查询协议返回 PG 文本，扩展协议返回 `Date`）。
 *
 * @param row - 驱动原始行
 * @returns 契约行（时间戳为 ISO 串或 null）
 */
function normalizeDeviceRow(row: AdminDeviceRow): AdminDeviceRow {
  return {
    ...row,
    lastHeartbeatAt: toIsoTimestamp(row.lastHeartbeatAt),
    lastSeenAt: toIsoTimestamp(row.lastSeenAt),
    joinedAt: toIsoTimestamp(row.joinedAt),
    endedAt: toIsoTimestamp(row.endedAt),
  };
}

/** 列表入参。 */
export interface ListAdminAccountDevicesInput {
  /** 账号 ID */
  accountId: string;
  /** 关键词（匹配设备名，忽略大小写） */
  q?: string | undefined;
  /** 设备状态筛选；缺省排除 `removed` */
  status?: "active" | "suspended" | "removed" | undefined;
  /** 角色筛选 */
  role?: "master" | "member" | undefined;
  /** 设备 ID 精确匹配 */
  deviceId?: string | undefined;
  /** 平台筛选（精确匹配，如 `windows` / `macos` / `linux`） */
  platform?: string | undefined;
  /** 设备类型筛选 */
  deviceType?: "phone" | "tablet" | "tv" | "desktop" | "other" | undefined;
  /** keyset 游标（上一页末行） */
  cursor?: { lastSeenAt: string | null; deviceId: string } | undefined;
  /** 每页条数（1~50） */
  limit: number;
  /** 查询客户端（测试注入；默认 `db`） */
  client?: DevicesAdminQueryClient | undefined;
}

/** 列表结果。 */
export interface ListAdminAccountDevicesResult {
  /** 当前页行 */
  items: AdminDeviceRow[];
  /** 下一页游标（无更多为 null） */
  nextCursor: string | null;
}

/** 游标载荷版本（与 `src/lib/contract/cursor.ts` 一致）。 */
const CURSOR_VERSION = 1;

/**
 * keyset 谓词：`(last_seen_at, device_id) < (value, id)`（NULLS LAST 语义）。
 *
 * @param cursor - 游标
 * @returns WHERE 片段
 */
function buildCursorFilter(cursor: { lastSeenAt: string | null; deviceId: string }): SQL {
  if (cursor.lastSeenAt === null) {
    return sql`(d.last_seen_at IS NULL AND d.device_id < ${cursor.deviceId})`;
  }
  const value = cursor.lastSeenAt;

  return sql`(
    d.last_seen_at < ${value}
    OR d.last_seen_at IS NULL
    OR (d.last_seen_at = ${value} AND d.device_id < ${cursor.deviceId})
  )`;
}

/**
 * 解析设备列表游标。
 *
 * @param token - 不透明游标串
 * @returns 游标对象；非法/过期/版本不符为 null（调用方映射 `EC-55`）
 */
export function parseAdminDeviceCursor(
  token: string,
): { lastSeenAt: string | null; deviceId: string } | null {
  const record = tryDecodeCursor(token);
  if (record === null) return null;
  const { deviceId, lastSeenAt } = record;
  if (record.v !== CURSOR_VERSION) return null;
  if (typeof deviceId !== "string" || deviceId.length === 0) return null;
  if (
    lastSeenAt !== null &&
    (typeof lastSeenAt !== "string" || toIsoTimestamp(lastSeenAt) === null)
  ) {
    return null;
  }
  return {
    lastSeenAt: typeof lastSeenAt === "string" ? lastSeenAt : null,
    deviceId,
  };
}

/** 组装列表筛选条件（状态缺省排除已移除；其余条件精确/模糊匹配） */
function buildDeviceFilters(
  input: Pick<
    ListAdminAccountDevicesInput,
    "accountId" | "status" | "role" | "q" | "deviceId" | "platform" | "deviceType" | "cursor"
  >,
): SQL[] {
  const where: SQL[] = [sql`d.account_id = ${input.accountId}`];
  if (input.status === undefined) where.push(sql`d.status <> 'removed'`);
  else where.push(sql`d.status = ${input.status}`);
  if (input.role !== undefined) where.push(sql`d.role = ${input.role}`);
  if (input.q !== undefined) where.push(sql`d.name ILIKE ${`%${input.q}%`}`);
  if (input.deviceId !== undefined) where.push(sql`d.device_id = ${input.deviceId}`);
  if (input.platform !== undefined) where.push(sql`d.platform = ${input.platform}`);
  if (input.deviceType !== undefined) where.push(sql`d.device_type = ${input.deviceType}`);
  if (input.cursor !== undefined) where.push(buildCursorFilter(input.cursor));
  return where;
}

/**
 * 按账号列出设备（未移除，按最近活跃倒序）。
 *
 * @param input - 账号、游标与条数
 * @returns 当前页与下一页游标
 */
export async function listAdminAccountDevices(
  input: ListAdminAccountDevicesInput,
): Promise<ListAdminAccountDevicesResult> {
  const client = input.client ?? db;
  const where = buildDeviceFilters(input);

  const query = sql`
    SELECT
      d.device_id AS "deviceId",
      d.name AS "name",
      d.platform AS "platform",
      d.app_version AS "appVersion",
      d.device_model AS "deviceModel",
      d.device_type AS "deviceType",
      d.role AS "role",
      d.status AS "status",
      d.last_heartbeat_at AS "lastHeartbeatAt",
      d.last_seen_at AS "lastSeenAt",
      d.slot_held AS "slotHeld",
      l.joined_via AS "joinedVia",
      l.joined_at AS "joinedAt",
      l.ended_at AS "endedAt"
    FROM devices AS d
    LEFT JOIN LATERAL (
      SELECT link.joined_via, link.joined_at, link.ended_at
      FROM device_account_links AS link
      WHERE link.device_id = d.device_id AND link.account_id = ${input.accountId}
      ORDER BY link.joined_at DESC
      LIMIT 1
    ) AS l ON true
    WHERE ${sql.join(where, sql` AND `)}
    ORDER BY d.last_seen_at DESC NULLS LAST, d.device_id DESC
    LIMIT ${input.limit + 1}
  `;

  const rows = dbRows<AdminDeviceRow>(await client.execute(query));
  const items = rows.slice(0, input.limit).map(normalizeDeviceRow);
  const last = items.at(-1);
  const nextCursor =
    rows.length > input.limit && last !== undefined
      ? encodeCursor({
          v: CURSOR_VERSION,
          lastSeenAt: last.lastSeenAt,
          deviceId: last.deviceId,
        })
      : null;

  return { items, nextCursor };
}

/** 解绑结果。 */
export interface UnbindAdminDeviceResult {
  /** 是否确有有效关联被解除（false 表示已解绑或不存在） */
  unbound: boolean;
}

/**
 * 解绑设备（仅成员设备；主设备的拒绝由调用方负责）。
 *
 * 语义：`device_account_links` 由 `active` 改 `left` 并写 `ended_at`；
 * `devices.account_id` 置 null、`slot_held` 释放（额度回吐）。
 *
 * @param input - 账号、设备与时间
 * @returns 解绑结果
 */
export async function unbindAdminDevice(input: {
  accountId: string;
  deviceId: string;
  now: Date;
  client?: DevicesAdminQueryClient | undefined;
}): Promise<UnbindAdminDeviceResult> {
  const client = input.client ?? db;
  const now = input.now.toISOString();
  const query = sql`
    WITH closed AS (
      UPDATE device_account_links
      SET status = 'left', ended_at = ${now}
      WHERE device_id = ${input.deviceId}
        AND account_id = ${input.accountId}
        AND status = 'active'
      RETURNING device_id
    ), released AS (
      UPDATE devices
      SET account_id = NULL, slot_held = false, updated_at = ${now}
      WHERE device_id = ${input.deviceId}
        AND account_id = ${input.accountId}
        AND (
          EXISTS (SELECT 1 FROM closed)
          OR NOT EXISTS (
            SELECT 1 FROM device_account_links
            WHERE device_id = ${input.deviceId}
              AND status = 'active'
          )
        )
      RETURNING device_id
    )
    SELECT count(*)::int AS "unbound" FROM released
  `;
  const rows = dbRows<{ unbound: number }>(await client.execute(query));

  return { unbound: (rows[0]?.unbound ?? 0) > 0 };
}

/** 强制下线结果。 */
export interface ForceLogoutAdminDeviceResult {
  /** 吊销的会话数 */
  revokedSessions: number;
}

/**
 * 强制下线（吊销设备会话 + 清自救码）。
 *
 * 设备下次心跳/调用因令牌失效被要求重新认证；不改变 `devices.status`，
 * 因此不会把设备移出防护组。
 *
 * @param input - 设备与时间
 * @returns 吊销会话数
 */
export async function forceLogoutAdminDevice(input: {
  deviceId: string;
  now: Date;
  client?: DevicesAdminQueryClient | undefined;
}): Promise<ForceLogoutAdminDeviceResult> {
  const client = input.client ?? db;
  const now = input.now.toISOString();
  const query = sql`
    WITH revoked AS (
      DELETE FROM device_sessions
      WHERE device_id = ${input.deviceId}
      RETURNING token_hash
    ), cleared AS (
      UPDATE devices
      SET resume_code_hash = NULL, resume_code_expires_at = NULL, updated_at = ${now}
      WHERE device_id = ${input.deviceId}
      RETURNING device_id
    )
    SELECT count(*)::int AS "revokedSessions" FROM revoked
  `;
  const rows = dbRows<{ revokedSessions: number }>(await client.execute(query));

  return { revokedSessions: rows[0]?.revokedSessions ?? 0 };
}
