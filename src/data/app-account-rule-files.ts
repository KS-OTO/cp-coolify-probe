/**
 * A13「v1 遗留」tab 数据访问：按 APP 账号桥接的 staff 身份读取 `rule_files`。
 *
 * 桥接口径与 `src/data/app-account-detail.ts` 的 `legacyUserId` 完全一致：
 * `app_accounts.casdoor_sub = accounts.account_id`（多行时取最早建档的一条），
 * 再以 `accounts.user_id = rule_files.user_id` 关联 v1 规则文件。
 *
 * 单条 SQL（两个 LATERAL）完成「账号存在性 + 身份桥接 + 文件分页」：
 * - 账号不存在 → 零行 → 返回 `null`（procedure 映射 `NOT_FOUND`）；
 * - 账号存在但无桥接/无文件 → 一行全 NULL → 返回空页（UI 给明确空态）。
 *
 * 分页为 keyset：`updated_at DESC, id DESC`，多取一条探测下一页；游标经
 * `src/lib/cursor.ts` 加密，端侧不可解析（契约 C-05）。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { encodeCursor, tryDecodeCursor } from "@/lib/cursor";

/** 本模块使用的最小查询客户端接口（`db` 与事务皆满足）。 */
export interface AppAccountRuleFilesQueryClient {
  /** 执行原生 SQL（drizzle `db.execute` 契约：返回行数组） */
  execute: (query: SQL) => Promise<unknown>;
}

/** v1 规则文件行（A13 遗留 tab 列）。 */
export interface AdminAccountRuleFile {
  /** 文件记录 ID（Nano ID 21） */
  id: string;
  /** 用户可读文件名 */
  name: string;
  /** 字节大小 */
  sizeBytes: number;
  /** JSONL 行数 */
  lineCount: number;
  /** 版本（覆盖自增） */
  version: number;
  /** 最近写入设备标识 */
  lastDeviceId: string | null;
  /** 创建时间 */
  createdAt: Date;
  /** 最近更新时间（排序键） */
  updatedAt: Date;
}

/** keyset 游标载荷。 */
export interface AdminAccountRuleFileCursor {
  /** 上一页末行的 `updated_at` */
  updatedAt: Date;
  /** 上一页末行的 `id` */
  id: string;
}

/** 列表入参。 */
export interface ListAdminAccountRuleFilesInput {
  /** APP 账号 ID（`app_accounts.account_id`） */
  accountId: string;
  /** 每页条数（1~50） */
  limit: number;
  /** keyset 游标（上一页末行） */
  cursor?: AdminAccountRuleFileCursor | undefined;
  /** 查询客户端（测试注入；默认 `db`） */
  client?: AppAccountRuleFilesQueryClient | undefined;
}

/** 列表结果。 */
export interface ListAdminAccountRuleFilesResult {
  /** 当前页文件 */
  items: AdminAccountRuleFile[];
  /** 下一页游标（无更多为 null） */
  nextCursor: string | null;
}

/** 游标载荷版本（与 `src/lib/contract/cursor.ts` 一致）。 */
const CURSOR_VERSION = 1;

/** SQL 行形态：账号存在但无桥接/无文件时除 `id` 外全部为 NULL。 */
interface RuleFileRow {
  id: string | null;
  name: string | null;
  sizeBytes: number | string | null;
  lineCount: number | string | null;
  version: number | string | null;
  lastDeviceId: string | null;
  /** 原生 SQL 下 PostgreSQL `timestamptz` 可能以 ISO 字符串返回 */
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

/**
 * keyset 谓词：`(updated_at, id) < (value, id)`（倒序下一页）。
 *
 * @param cursor - 游标
 * @returns WHERE 片段
 */
function buildCursorFilter(cursor: AdminAccountRuleFileCursor): SQL {
  const value = cursor.updatedAt.toISOString();

  return sql`(
    r.updated_at < ${value}
    OR (r.updated_at = ${value} AND r.id < ${cursor.id})
  )`;
}

/**
 * 解析规则文件列表游标。
 *
 * @param token - 不透明游标串
 * @returns 游标对象；非法/版本不符为 null（调用方映射 `VALIDATION_ERROR`）
 */
export function parseAdminAccountRuleFileCursor(token: string): AdminAccountRuleFileCursor | null {
  const record = tryDecodeCursor(token);
  if (record === null || record.v !== CURSOR_VERSION) return null;
  const { id, updatedAt } = record;
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof updatedAt !== "string") return null;
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) return null;

  return { updatedAt: parsed, id };
}

/**
 * 账号存在但无文件时，LATERAL 产出一行全 NULL；过滤出真实文件行。
 *
 * @param row - SQL 行
 * @returns 是否为真实文件行
 */
function isFileRow(row: RuleFileRow): boolean {
  return (
    row.id !== null &&
    row.name !== null &&
    row.sizeBytes !== null &&
    row.lineCount !== null &&
    row.version !== null &&
    row.createdAt !== null &&
    row.updatedAt !== null
  );
}

/**
 * 原始行 → 领域行。
 *
 * `pg` 在原生 SQL 下把 `timestamptz` 还原成 ISO 字符串、把 `bigint` 还原成字符串，
 * 这里统一收敛为 `Date` / `number`，避免下游 `toISOString()` 抛
 * `TypeError: last.updatedAt.toISOString is not a function`（A13 遗留 tab 分页 500）。
 *
 * @param row - 已通过 `isFileRow` 的行
 * @returns 领域行
 */
function toAccountRuleFile(row: RuleFileRow): AdminAccountRuleFile {
  return {
    id: row.id ?? "",
    name: row.name ?? "",
    sizeBytes: Number(row.sizeBytes ?? 0),
    lineCount: Number(row.lineCount ?? 0),
    version: Number(row.version ?? 0),
    lastDeviceId: row.lastDeviceId,
    createdAt: new Date(row.createdAt ?? 0),
    updatedAt: new Date(row.updatedAt ?? 0),
  };
}

/**
 * 按账号列出 v1 遗留规则文件（按最近更新倒序，keyset 分页）。
 *
 * @param input - 账号、游标与条数
 * @returns 当前页与下一页游标；账号不存在为 `null`
 */
export async function listAdminAccountRuleFiles(
  input: ListAdminAccountRuleFilesInput,
): Promise<ListAdminAccountRuleFilesResult | null> {
  const client = input.client ?? db;
  const query = sql`
    SELECT
      rf.id AS "id",
      rf.name AS "name",
      rf.size_bytes::int AS "sizeBytes",
      rf.line_count AS "lineCount",
      rf.version AS "version",
      rf.last_device_id AS "lastDeviceId",
      rf.created_at AS "createdAt",
      rf.updated_at AS "updatedAt"
    FROM users AS u
    LEFT JOIN LATERAL (
      SELECT
        r.id, r.name, r.size_bytes, r.line_count, r.version,
        r.last_device_id, r.created_at, r.updated_at
      FROM rule_files AS r
      WHERE r.user_id = u.id
      ${input.cursor === undefined ? sql`` : sql`AND ${buildCursorFilter(input.cursor)}`}
      ORDER BY r.updated_at DESC, r.id DESC
      LIMIT ${input.limit + 1}
    ) AS rf ON true
    WHERE u.id = ${input.accountId}
    ORDER BY rf.updated_at DESC NULLS LAST, rf.id DESC NULLS LAST
  `;

  const rows = dbRows<RuleFileRow>(await client.execute(query));
  if (rows.length === 0) return null;

  const files = rows.flatMap((row) => (isFileRow(row) ? [toAccountRuleFile(row)] : []));
  const hasMore = files.length > input.limit;
  const items = hasMore ? files.slice(0, input.limit) : files;
  const last = items.at(-1);
  const nextCursor =
    hasMore && last !== undefined
      ? encodeCursor({
          v: CURSOR_VERSION,
          updatedAt: last.updatedAt.toISOString(),
          id: last.id,
        })
      : null;

  return { items, nextCursor };
}
