/**
 * 防护配置管理面数据访问（A14 `GET /admin/policies/{policyId}`）。
 *
 * 只读为主：条目、网络策略、应用回执均为观测面，**不提供编辑入口**（条目与
 * 网络策略的写入权仅属 APP 设备侧，见集成方案 C-23 / API-16~22 / API-49）。
 * 唯一写操作是归档策略集（`deactivate`），由 procedure 记审计。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { encodeCursor, tryDecodeCursor } from "@/lib/cursor";
import { toIsoTimestamp } from "@/lib/timestamp";

import { pushEntryFilters, type AdminEntryFilters } from "./policies-admin-filters";
import {
  normalizeDevices,
  normalizeEntryRow,
  normalizeNetworkPolicy,
  normalizeReceipt,
  type RawApplyReceipt,
  type RawNetworkPolicy,
} from "./policies-admin-rows";

/** 本模块使用的最小查询客户端接口（`db` 与事务皆满足）。 */
export interface PoliciesAdminQueryClient {
  /** 执行原生 SQL（drizzle `db.execute` 契约：返回行数组） */
  execute: (query: SQL) => Promise<unknown>;
}

/** 策略集摘要 + 计数（A14 页头）。 */
export interface AdminPolicyDetail {
  /** 策略集 ID */
  policyId: string;
  /** 账号 ID */
  accountId: string;
  /** 账号展示名（可能为 null） */
  accountDisplayName: string | null;
  /** 账号脱敏邮箱 */
  accountEmailMasked: string;
  /** 名称 */
  name: string;
  /** `active` / `archived` */
  status: string;
  /** 策略对象版本 */
  policyRevision: number;
  /** 条目版本 */
  entriesRevision: number;
  /** 网络策略版本 */
  networkPolicyRevision: number;
  /** 合并规范版本 */
  mergeSpecVersion: string;
  /** 建档时间 */
  createdAt: string;
  /** 更新时间（ISO 8601） */
  updatedAt: string;
  /** 活跃条目数（未删除） */
  activeEntryCount: number;
  /** 墓碑条目数 */
  deletedEntryCount: number;
  /** 黑名单条目数（未删除） */
  blacklistCount: number;
  /** 白名单条目数（未删除） */
  whitelistCount: number;
  /** 来源条目数（未删除，`origin = 'source'`） */
  sourceEntryCount: number;
  /** 设备摘要（≤3 条，按最近活跃倒序） */
  devices: AdminPolicyDeviceSummary[];
  /** 设备总数（未移除） */
  deviceCount: number;
}

/** A14 设备摘要行。 */
export interface AdminPolicyDeviceSummary {
  /** 设备 ID */
  deviceId: string;
  /** 设备名 */
  name: string;
  /** `master` / `member` */
  role: string;
  /** `active` / `suspended` */
  status: string;
  /** 最近活跃 */
  lastSeenAt: string | null;
}

/** 条目行（条目表列）。 */
export interface AdminPolicyEntryRow {
  /** 条目 ID */
  entryId: string;
  /** `blacklist` / `whitelist` */
  kind: string;
  /** `domain` / `wildcard` / `regex` / `adblock` */
  entryType: string;
  /** 规范化 pattern */
  pattern: string;
  /** 客户端原始输入 */
  rawPattern: string;
  /** `user` / `source` */
  origin: string;
  /** 来源 ID（`origin=source` 时有值） */
  sourceId: string | null;
  /** 备注 */
  note: string | null;
  /** 分类标签 */
  category: string | null;
  /** 是否启用 */
  enabled: boolean;
  /** 墓碑时间（非空即已删除） */
  deletedAt: string | null;
  /** 更新时间（排序键，ISO 8601） */
  updatedAt: string;
}

/** 条目列表入参。 */
export interface ListAdminPolicyEntriesInput extends AdminEntryFilters {
  /** 策略集 ID */
  policyId: string;
  /** 名单类型筛选 */
  kind?: "blacklist" | "whitelist" | undefined;
  /** 是否包含墓碑条目（默认 false；true 时上限 20） */
  includeDeleted?: boolean | undefined;
  /** keyset 游标 */
  cursor?: { updatedAt: string; entryId: string } | undefined;
  /** 每页条数（1~50；含墓碑时 1~20） */
  limit: number;
  /** 查询客户端（测试注入） */
  client?: PoliciesAdminQueryClient | undefined;
}

/** 条目列表结果。 */
export interface ListAdminPolicyEntriesResult {
  /** 当前页 */
  items: AdminPolicyEntryRow[];
  /** 下一页游标 */
  nextCursor: string | null;
}

/** 网络策略投影（A14 折叠面板）。 */
export interface AdminNetworkPolicy {
  /** resolution 模式 */
  resolutionMode: string | null;
  /** DNS 模式 */
  dnsMode: string | null;
  /** 上游 DNS（`{url,protocol,source}[]` 原始 JSON） */
  upstreams: unknown;
  /** 上游选择模式 */
  upstreamMode: string | null;
  /** 解析超时 */
  timeoutMs: number | null;
  /** bootstrap DNS */
  bootstrapDns: unknown;
  /** 回退上游 */
  fallbackUpstreams: unknown;
  /** 缓存开关 */
  cacheEnabled: boolean | null;
  /** 缓存容量（MB） */
  cacheSizeMb: number | null;
  /** 乐观缓存 */
  cacheOptimistic: boolean | null;
  /** 最小 TTL */
  cacheMinTtl: number | null;
  /** 最大 TTL */
  cacheMaxTtl: number | null;
  /** 拦截模式 */
  blockMode: string | null;
  /** 自定义拦截 IP */
  blockCustomIps: unknown;
  /** 拦截 TTL */
  blockedTtlSeconds: number | null;
  /** 是否拦截 AAAA */
  blockAaaa: boolean | null;
  /** 更新时间（ISO 8601） */
  updatedAt: string;
  /** 最后写入设备 */
  updatedByDeviceId: string | null;
}

/** 应用回执行（A14 回执列表）。 */
export interface AdminApplyReceiptRow {
  /** 设备 ID */
  deviceId: string;
  /** 设备名 */
  deviceName: string | null;
  /** 设备当前状态 */
  deviceStatus: string | null;
  /** 应用到的 revision */
  revision: number;
  /** `applied` / `rejected` / `failed` / `rolled_back` */
  result: string;
  /** 错误码（失败时） */
  errorCode: string | null;
  /** 应用时间（ISO 8601） */
  appliedAt: string;
  /** 应用耗时 */
  durationMs: number | null;
  /** 冲突数 */
  conflictCount: number;
}

/** 游标载荷版本。 */
const CURSOR_VERSION = 1;

/** 含墓碑时的每页上限（墓碑行只用于排查）。 */
const DELETED_PAGE_MAX = 20;

/**
 * 解析条目列表游标。
 *
 * @param token - 不透明游标串
 * @returns 游标对象；非法/版本不符为 null
 */
export function parseAdminEntryCursor(
  token: string,
): { updatedAt: string; entryId: string } | null {
  const record = tryDecodeCursor(token);
  if (record === null || record.v !== CURSOR_VERSION) return null;
  const { updatedAt, entryId } = record;
  if (typeof entryId !== "string" || entryId.length === 0 || typeof updatedAt !== "string") {
    return null;
  }
  if (toIsoTimestamp(updatedAt) === null) return null;

  return { updatedAt, entryId };
}

/** 策略集详情查询（条目计数 + 设备摘要，两个 LATERAL）。 */
// oxlint-disable-next-line max-lines-per-function -- 单条聚合 SQL 是声明式结构，拆片会掩盖 LATERAL 子查询的归属
function buildPolicyDetailQuery(policyId: string) {
  return sql`
    SELECT
      r.policy_id AS "policyId",
      r.account_id AS "accountId",
      a.name AS "accountDisplayName",
      coalesce(regexp_replace(a.email, '^(.).*(@.*)$', '\\1***\\2'), '') AS "accountEmailMasked",
      r.name AS "name",
      r.status AS "status",
      r.policy_revision AS "policyRevision",
      r.entries_revision AS "entriesRevision",
      r.network_policy_revision AS "networkPolicyRevision",
      r.merge_spec_version AS "mergeSpecVersion",
      r.created_at AS "createdAt",
      r.updated_at AS "updatedAt",
      e.active_count AS "activeEntryCount",
      e.deleted_count AS "deletedEntryCount",
      e.blacklist_count AS "blacklistCount",
      e.whitelist_count AS "whitelistCount",
      e.source_count AS "sourceEntryCount",
      dev.device_count AS "deviceCount",
      dev.summary AS "devices"
    FROM rule_sets AS r
    JOIN users AS a ON a.id = r.account_id
    LEFT JOIN LATERAL (
      SELECT
        (count(*) FILTER (WHERE en.deleted_at IS NULL))::int AS active_count,
        (count(*) FILTER (WHERE en.deleted_at IS NOT NULL))::int AS deleted_count,
        (count(*) FILTER (WHERE en.deleted_at IS NULL AND en.kind = 'blacklist'))::int
          AS blacklist_count,
        (count(*) FILTER (WHERE en.deleted_at IS NULL AND en.kind = 'whitelist'))::int
          AS whitelist_count,
        (count(*) FILTER (WHERE en.deleted_at IS NULL AND en.origin = 'source'))::int
          AS source_count
      FROM rule_entries AS en
      WHERE en.policy_id = r.policy_id
    ) AS e ON true
    LEFT JOIN LATERAL (
      SELECT
        (count(*))::int AS device_count,
        coalesce(
          json_agg(
            json_build_object(
              'deviceId', d.device_id,
              'name', d.name,
              'role', d.role,
              'status', d.status,
              'lastSeenAt', d.last_seen_at
            )
            ORDER BY d.last_seen_at DESC NULLS LAST
          ) FILTER (WHERE d.rn <= 3),
          '[]'::json
        ) AS summary
      FROM (
        SELECT
          d0.device_id,
          d0.name,
          d0.role,
          d0.status,
          d0.last_seen_at,
          row_number() OVER (ORDER BY d0.last_seen_at DESC NULLS LAST) AS rn
        FROM devices AS d0
        WHERE d0.account_id = r.account_id AND d0.status <> 'removed'
      ) AS d
    ) AS dev ON true
    WHERE r.policy_id = ${policyId}
    LIMIT 1
  `;
}

/**
 * 策略集详情（含计数与设备摘要）。
 *
 * @param policyId - 策略集 ID
 * @param client - 查询客户端（测试注入）
 * @returns 详情；不存在为 null
 */
export async function getAdminPolicy(
  policyId: string,
  client?: PoliciesAdminQueryClient,
): Promise<AdminPolicyDetail | null> {
  const runner = client ?? db;
  const rows = dbRows<AdminPolicyDetail & { devices: unknown }>(
    await runner.execute(buildPolicyDetailQuery(policyId)),
  );
  const row = rows[0];
  if (row === undefined) return null;

  return {
    ...row,
    createdAt: toIsoTimestamp(row.createdAt) ?? "",
    updatedAt: toIsoTimestamp(row.updatedAt) ?? "",
    devices: normalizeDevices(row.devices),
  };
}

/**
 * 列出策略集条目（keyset `updated_at DESC, entry_id DESC`）。
 *
 * @param input - 策略集、筛选、游标与条数
 * @returns 当前页与下一页游标
 */
export async function listAdminPolicyEntries(
  input: ListAdminPolicyEntriesInput,
): Promise<ListAdminPolicyEntriesResult> {
  const runner = input.client ?? db;
  const limit =
    input.includeDeleted === true ? Math.min(input.limit, DELETED_PAGE_MAX) : input.limit;
  const where: SQL[] = [sql`en.policy_id = ${input.policyId}`];
  if (input.includeDeleted !== true) where.push(sql`en.deleted_at IS NULL`);
  if (input.kind !== undefined) where.push(sql`en.kind = ${input.kind}`);
  pushEntryFilters(where, input);
  if (input.cursor !== undefined) {
    const { updatedAt, entryId } = input.cursor;
    const value = updatedAt;
    where.push(
      sql`(en.updated_at < ${value} OR (en.updated_at = ${value} AND en.entry_id < ${entryId}))`,
    );
  }

  const query = sql`
    SELECT
      en.entry_id AS "entryId",
      en.kind AS "kind",
      en.entry_type AS "entryType",
      en.pattern AS "pattern",
      en.raw_pattern AS "rawPattern",
      en.origin AS "origin",
      en.source_id AS "sourceId",
      en.note AS "note",
      en.category AS "category",
      en.enabled AS "enabled",
      en.deleted_at AS "deletedAt",
      en.updated_at AS "updatedAt"
    FROM rule_entries AS en
    WHERE ${sql.join(where, sql` AND `)}
    ORDER BY en.updated_at DESC, en.entry_id DESC
    LIMIT ${limit + 1}
  `;
  const rows = dbRows<AdminPolicyEntryRow>(await runner.execute(query));
  const items = rows.slice(0, limit).map(normalizeEntryRow);
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last !== undefined
      ? encodeCursor({
          v: CURSOR_VERSION,
          updatedAt: last.updatedAt,
          entryId: last.entryId,
        })
      : null;

  return { items, nextCursor };
}

/**
 * 读取网络策略（无行为 null）。
 *
 * @param policyId - 策略集 ID
 * @param client - 查询客户端
 * @returns 网络策略或 null
 */
export async function getAdminNetworkPolicy(
  policyId: string,
  client?: PoliciesAdminQueryClient,
): Promise<AdminNetworkPolicy | null> {
  const runner = client ?? db;
  const query = sql`
    SELECT
      np.resolution_mode AS "resolutionMode",
      np.dns_mode AS "dnsMode",
      np.upstreams AS "upstreams",
      np.upstream_mode AS "upstreamMode",
      np.timeout_ms AS "timeoutMs",
      np.bootstrap_dns AS "bootstrapDns",
      np.fallback_upstreams AS "fallbackUpstreams",
      np.cache_enabled AS "cacheEnabled",
      np.cache_size_mb AS "cacheSizeMb",
      np.cache_optimistic AS "cacheOptimistic",
      np.cache_min_ttl AS "cacheMinTtl",
      np.cache_max_ttl AS "cacheMaxTtl",
      np.block_mode AS "blockMode",
      np.block_custom_ips AS "blockCustomIps",
      np.blocked_ttl_seconds AS "blockedTtlSeconds",
      np.block_aaaa AS "blockAaaa",
      np.updated_at AS "updatedAt",
      np.updated_by_device_id AS "updatedByDeviceId"
    FROM network_policies AS np
    WHERE np.policy_id = ${policyId}
    LIMIT 1
  `;
  const rows = dbRows<RawNetworkPolicy>(await runner.execute(query));
  const row = rows[0];
  if (row === undefined) return null;

  return normalizeNetworkPolicy(row);
}

/**
 * 列出最近应用回执（按应用时间倒序）。
 *
 * @param input - 策略集、条数与客户端
 * @returns 回执行（≤10）
 */
export async function listAdminPolicyReceipts(input: {
  policyId: string;
  limit: number;
  client?: PoliciesAdminQueryClient | undefined;
}): Promise<AdminApplyReceiptRow[]> {
  const runner = input.client ?? db;
  const query = sql`
    SELECT
      ar.device_id AS "deviceId",
      d.name AS "deviceName",
      d.status AS "deviceStatus",
      ar.revision AS "revision",
      ar.result AS "result",
      ar.error_code AS "errorCode",
      ar.applied_at AS "appliedAt",
      ar.duration_ms AS "durationMs",
      ar.conflict_count AS "conflictCount"
    FROM policy_apply_records AS ar
    LEFT JOIN devices AS d ON d.device_id = ar.device_id
    WHERE ar.policy_id = ${input.policyId}
    ORDER BY ar.applied_at DESC
    LIMIT ${input.limit}
  `;

  const rows = dbRows<RawApplyReceipt>(await runner.execute(query));

  return rows.map(normalizeReceipt);
}

/**
 * 归档策略集（幂等：已归档返回 `archived: false`）。
 *
 * @param input - 策略集、时间与客户端
 * @returns 是否本次实际归档
 */
export async function deactivateAdminPolicy(input: {
  policyId: string;
  now: Date;
  client?: PoliciesAdminQueryClient | undefined;
}): Promise<{ archived: boolean }> {
  const runner = input.client ?? db;
  const now = input.now.toISOString();
  const query = sql`
    UPDATE rule_sets
    SET status = 'archived', policy_revision = policy_revision + 1, updated_at = ${now}
    WHERE policy_id = ${input.policyId} AND status = 'active'
    RETURNING policy_id
  `;
  const rows = dbRows<{ policy_id: string }>(await runner.execute(query));

  return { archived: rows.length > 0 };
}
