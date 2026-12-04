/**
 * 设备清单读模型（APP v2.0 API-60：`GET /api/v1/devices`）。
 *
 * 与 `devices-admin.ts` 同一 keyset 口径（`last_seen_at DESC NULLS LAST, device_id DESC`），
 * 但面向端侧只有两件事：
 * - 本账号**未移除**设备（`status <> 'removed'`），附统计同意状态与加入时间；
 * - 统计同意数（`granted` 且 `device.status='active'`）。
 *
 * 不暴露：库内主键、IP、地理位置、规则内容、公钥与令牌散列。
 * 游标复用 `lib/cursor`（AES-GCM 不透明串）；非法游标由调用方回退首屏，本模块不做 422。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { encodeCursor, tryDecodeCursor } from "@/lib/cursor";

/** 本模块使用的最小查询客户端接口（`db` 与事务皆满足）。 */
export interface DevicesListQueryClient {
  /** 执行原生 SQL（drizzle `db.execute` 契约：返回行数组） */
  execute: (query: SQL) => Promise<unknown>;
}

/** 统计同意状态（无记录时为 `unset`，对齐 APP `02_设备与邀请.md` §1.7）。 */
export type DeviceListConsentState = "granted" | "revoked" | "unset";

/** 设备清单行（内部形状；`accountId` 只用于越权判定，不对外）。 */
export interface DeviceListRow {
  /** 对外不透明设备 ID（`dev_` 前缀） */
  deviceId: string;
  /** 库内归属账号（设备令牌通道据此判 `EC-29`） */
  accountId: string | null;
  /** 端侧可读名称 */
  name: string;
  /** `master` / `member` */
  role: string;
  /** `active` / `suspended`（列表不含 removed） */
  status: string;
  /** 平台枚举 */
  platform: string;
  /** 最近上报的 APP 版本 */
  appVersion: string | null;
  /** 设备型号（旧客户端为 null） */
  deviceModel?: string | null;
  /** 设备类型（旧客户端为 null） */
  deviceType?: "phone" | "tablet" | "tv" | "desktop" | "other" | null;
  /** 最近活跃（排序键，可为 null） */
  lastSeenAt: Date | null;
  /** 建立关联时间（无 active 关联时为 null） */
  joinedAt: Date | null;
  /** 统计同意状态 */
  statsConsentState: DeviceListConsentState;
}

/** keyset 游标载荷（解密后）。 */
export interface DeviceListCursor {
  /** 上一页末行的 `lastSeenAt` */
  lastSeenAt: Date | null;
  /** 上一页末行的 `deviceId` */
  deviceId: string;
}

/** 列设备入参。 */
export interface ListAccountDevicesInput {
  /** 账号 ID */
  accountId: string;
  /** 每页条数（1~100，由 procedure 校验） */
  limit: number;
  /** keyset 游标（非法游标由调用方丢弃，不传即首屏） */
  cursor?: DeviceListCursor | undefined;
  /** 是否读取统计同意状态（`include` 未含 `consent` 时跳过联表） */
  includeConsent: boolean;
  /** 查询客户端（测试注入；默认 `db`） */
  client?: DevicesListQueryClient;
}

/** 列设备结果。 */
export interface DeviceListPage {
  /** 当前页行 */
  items: DeviceListRow[];
  /** 下一页游标（无更多为 null） */
  nextCursor: string | null;
}

/** 游标载荷版本（与 `src/lib/cursor.ts` 一致） */
const CURSOR_VERSION = 1;
/** 无同意记录时的对外状态 */
const CONSENT_STATE_UNSET: DeviceListConsentState = "unset";

/**
 * keyset 谓词：`(last_seen_at, device_id) < (value, id)`（NULLS LAST 语义）。
 *
 * @param cursor - 游标
 * @returns WHERE 片段
 */
function buildCursorFilter(cursor: DeviceListCursor): SQL {
  if (cursor.lastSeenAt === null) {
    return sql`(d.last_seen_at IS NULL AND d.device_id < ${cursor.deviceId})`;
  }
  const value = cursor.lastSeenAt.toISOString();

  return sql`(
    d.last_seen_at < ${value}
    OR d.last_seen_at IS NULL
    OR (d.last_seen_at = ${value} AND d.device_id < ${cursor.deviceId})
  )`;
}

/**
 * 解析设备清单游标（宽容：非法/版本不符返回 null，调用方回退首屏）。
 *
 * @param token - 端侧回传的不透明串
 * @returns 游标；不可用为 null
 */
export function parseDeviceListCursor(token: string | undefined): DeviceListCursor | null {
  const payload = tryDecodeCursor(token);
  if (payload === null || payload.v !== CURSOR_VERSION) return null;
  const { deviceId, lastSeenAt } = payload;
  if (typeof deviceId !== "string" || deviceId.length === 0) return null;
  if (lastSeenAt === null) return { lastSeenAt: null, deviceId };
  if (typeof lastSeenAt !== "string") return null;
  const parsed = new Date(lastSeenAt);

  return Number.isNaN(parsed.getTime()) ? null : { lastSeenAt: parsed, deviceId };
}

/**
 * 设备行公共 SELECT（不含 WHERE/ORDER BY）。
 *
 * @param includeConsent - 是否读取同意状态
 * @returns SELECT ... FROM 片段
 */
function deviceListFrom(includeConsent: boolean): SQL {
  return sql`
    FROM devices AS d
    LEFT JOIN LATERAL (
      SELECT link.joined_at
      FROM device_account_links AS link
      WHERE link.device_id = d.device_id
        AND link.account_id = d.account_id
        AND link.status = 'active'
      ORDER BY link.joined_at DESC
      LIMIT 1
    ) AS l ON true
    ${includeConsent ? sql`LEFT JOIN stats_consents AS c ON c.device_id = d.device_id` : sql``}
  `;
}

/**
 * 设备行公共列。
 *
 * @param includeConsent - 是否读取同意状态
 * @returns SELECT 列表
 */
function deviceListColumns(includeConsent: boolean): SQL {
  return sql`
    d.device_id AS "deviceId",
    d.account_id AS "accountId",
    d.name AS "name",
    d.role AS "role",
    d.status AS "status",
    d.platform AS "platform",
    d.app_version AS "appVersion",
    d.device_model AS "deviceModel",
    d.device_type AS "deviceType",
    d.last_seen_at AS "lastSeenAt",
    l.joined_at AS "joinedAt",
    ${includeConsent ? sql`c.state AS "statsConsentState"` : sql`NULL::text AS "statsConsentState"`}
  `;
}

/**
 * 时间列归一（驱动可能回传 `Date`、ISO 串或 null）。
 *
 * @param value - 原始时间值
 * @returns `Date` 或 null
 */
function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value !== "string" || value.length === 0) return null;
  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 驱动行 → 领域行。
 *
 * @param raw - SQL 结果行
 * @returns 归一后的行
 */
function normalizeRow(raw: DeviceListRow): DeviceListRow {
  return {
    deviceId: raw.deviceId,
    accountId: raw.accountId,
    name: raw.name,
    role: raw.role,
    status: raw.status,
    platform: raw.platform,
    appVersion: raw.appVersion,
    deviceModel: raw.deviceModel ?? null,
    deviceType: raw.deviceType ?? null,
    lastSeenAt: toDate(raw.lastSeenAt),
    joinedAt: toDate(raw.joinedAt),
    statsConsentState:
      raw.statsConsentState === "granted" || raw.statsConsentState === "revoked"
        ? raw.statsConsentState
        : CONSENT_STATE_UNSET,
  };
}

/**
 * 按账号列出未移除设备（`last_seen_at DESC NULLS LAST, device_id DESC`）。
 *
 * @param input - 账号、条数、游标与同意开关
 * @returns 当前页与下一页游标
 */
export async function listAccountDevices(input: ListAccountDevicesInput): Promise<DeviceListPage> {
  const client = input.client ?? db;
  const where: SQL[] = [sql`d.account_id = ${input.accountId}`, sql`d.status <> 'removed'`];
  if (input.cursor !== undefined) where.push(buildCursorFilter(input.cursor));

  const query = sql`
    SELECT ${deviceListColumns(input.includeConsent)}
    ${deviceListFrom(input.includeConsent)}
    WHERE ${sql.join(where, sql` AND `)}
    ORDER BY d.last_seen_at DESC NULLS LAST, d.device_id DESC
    LIMIT ${input.limit + 1}
  `;

  const rows = dbRows<DeviceListRow>(await client.execute(query));
  const items = rows.slice(0, input.limit).map(normalizeRow);
  const last = items.at(-1);
  const nextCursor =
    rows.length > input.limit && last !== undefined
      ? encodeCursor({
          v: CURSOR_VERSION,
          lastSeenAt: last.lastSeenAt === null ? null : last.lastSeenAt.toISOString(),
          deviceId: last.deviceId,
        })
      : null;

  return { items, nextCursor };
}

/**
 * 读取单台未移除设备（设备令牌通道：只允许看自己）。
 *
 * @param deviceId - 设备令牌主体设备
 * @param includeConsent - 是否读取同意状态
 * @param client - 查询客户端（测试注入）
 * @returns 设备行；不存在或已移除为 null
 */
export async function readListedDevice(
  deviceId: string,
  includeConsent: boolean,
  client?: DevicesListQueryClient,
): Promise<DeviceListRow | null> {
  const queryClient = client ?? db;
  const query = sql`
    SELECT ${deviceListColumns(includeConsent)}
    ${deviceListFrom(includeConsent)}
    WHERE d.device_id = ${deviceId} AND d.status <> 'removed'
    LIMIT 1
  `;
  const rows = dbRows<DeviceListRow>(await queryClient.execute(query));
  const first = rows[0];

  return first === undefined ? null : normalizeRow(first);
}

/**
 * 统计已同意且 active 的设备数（`suspended` 不计，APP §1.5）。
 *
 * @param scope - 账号维度或单设备维度（键盘通道）
 * @returns 计数（0 起）
 */
export async function countConsentedDevices(
  scope: { accountId?: string | undefined; deviceId?: string | undefined },
  client?: DevicesListQueryClient,
): Promise<number> {
  const queryClient = client ?? db;
  const where: SQL[] = [sql`c.state = 'granted'`, sql`d.status = 'active'`];
  if (scope.accountId !== undefined) where.push(sql`d.account_id = ${scope.accountId}`);
  if (scope.deviceId !== undefined) where.push(sql`d.device_id = ${scope.deviceId}`);

  const query = sql`
    SELECT COUNT(*)::int AS "count"
    FROM stats_consents AS c
    JOIN devices AS d ON d.device_id = c.device_id
    WHERE ${sql.join(where, sql` AND `)}
  `;
  const rows = dbRows<{ count: number | string }>(await queryClient.execute(query));
  const first = rows[0];

  return first === undefined ? 0 : Number(first.count);
}
