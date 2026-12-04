/**
 * APP 账号管理面只读数据访问（A12 列表 / A13 详情）。
 *
 * 定位：后台运营视角读取 `app_accounts`（Casdoor 派生的 APP 身份）及其关联的
 * 设备、防护配置、统计同意聚合。**只读**——本模块不提供写入口，设备处置与
 * 策略集停用分别落在 `src/data/devices-admin.ts`、`src/data/policies-admin.ts`。
 *
 * 与 `src/data/app-accounts.ts` 的分工：后者是用户侧身份映射（`ensureAppAccount`），
 * 仅服务设备 claim 链路；本模块是后台展示面，字段口径见
 * `docs/requirements/v2.0/后台-APP业务域-页面设计.md` §2 / §3。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { encodeCursor, tryDecodeCursor } from "@/lib/cursor";
import { toIsoTimestamp } from "@/lib/timestamp";

/** 管理面账号行（列表与详情共用投影）。 */
export interface AdminAppAccountRow {
  /** 本地账号 ID（26 位 Crockford ULID） */
  accountId: string;
  /** Casdoor 展示名；未回填时为 null */
  displayName: string | null;
  /** 脱敏邮箱（`a***@example.com`） */
  emailMasked: string;
  /** 语言偏好 */
  locale: string | null;
  /** 时区偏好 */
  timezone: string | null;
  /** IdP issuer 原始值 */
  idpIssuer: string;
  /** 最近一次认证时间；从未登录为 null */
  lastAuthAt: string | null;
  /** 本地建档时间（ISO 8601） */
  createdAt: string;
  /** 活跃设备数（`status = 'active'`） */
  activeDevices: number;
  /** 未移除设备总数 */
  totalDevices: number;
  /** 首个防护配置 ID（按建档时间最早） */
  policyId: string | null;
  /** 防护配置状态（`active` / `archived`） */
  policyStatus: string | null;
  /** 防护配置名称（LATERAL 联查 `rule_sets.name`） */
  policyName: string | null;
  /** 已授权设备数 */
  grantedConsents: number;
  /** 已撤回设备数 */
  revokedConsents: number;
  /** 未表态设备数（同意表无行） */
  unsetConsents: number;
}

/** 驱动原始行：时间戳可能是 `Date`（扩展协议）或 PG 文本（简单查询协议）。 */
type RawAccountRow = Omit<AdminAppAccountRow, "lastAuthAt" | "createdAt"> & {
  /** 原始最近认证时间 */
  lastAuthAt: unknown;
  /** 原始建档时间 */
  createdAt: unknown;
};

/**
 * 归一列表行的时间戳字段。
 *
 * @param row - 驱动原始行
 * @returns 契约行（时间戳为 ISO 串）
 * @throws 建档时间不可解析（数据完整性失败，不应静默返回空串）
 */
function normalizeAccountRow(row: RawAccountRow): AdminAppAccountRow {
  const createdAt = toIsoTimestamp(row.createdAt);
  if (createdAt === null) {
    throw new TypeError(`users.created_at 不可解析：${row.accountId}`);
  }
  return { ...row, lastAuthAt: toIsoTimestamp(row.lastAuthAt), createdAt };
}

/** 列表筛选与排序。 */
export interface ListAdminAppAccountsInput {
  /** 关键词：展示名 / 脱敏邮箱 模糊匹配 */
  q?: string | undefined;
  /** 同意态筛选 */
  consent?: "granted" | "revoked" | "none" | undefined;
  /** 防护配置筛选 */
  policy?: "active" | "archived" | "none" | undefined;
  /** 建档时间下界（含） */
  from?: Date | undefined;
  /** 建档时间上界（含） */
  to?: Date | undefined;
  /** 排序字段 */
  sort: "lastAuthAt" | "createdAt";
  /** 排序方向 */
  order: "asc" | "desc";
  /** 游标：上一页末行的排序值 + 账号 ID */
  cursor?: { value: string | null; accountId: string } | undefined;
  /** 每页条数（1~50） */
  limit: number;
  /** 查询客户端（测试注入；默认 `db`） */
  client?: AdminQueryClient | undefined;
}

/** 列表结果。 */
export interface ListAdminAppAccountsResult {
  /** 当前页行 */
  items: AdminAppAccountRow[];
  /** 命中总数（封顶 `TOTAL_CAP`） */
  total: number;
  /** 总数是否被截断 */
  totalCapped: boolean;
  /** 下一页游标（无更多为 null） */
  nextCursor: string | null;
}

/** 本模块使用的最小查询客户端接口（`db` 与事务皆满足）。 */
export interface AdminQueryClient {
  /** 执行原生 SQL（drizzle `db.execute` 契约：返回行数组） */
  execute: (query: SQL) => Promise<unknown>;
}

/** 总数封顶值（超过即标记 `totalCapped`，避免大表全量 count）。 */
const TOTAL_CAP = 10000;

/** 排序字段 → SQL 列（含表别名 `a`）。 */
const SORT_COLUMNS = {
  lastAuthAt: sql`u.last_auth_at`,
  createdAt: sql`u.created_at`,
} as const;

/** 游标中携带的排序字段名（防止改排序后旧游标串页）。 */
export type AdminAccountSort = keyof typeof SORT_COLUMNS;

/** `q` → ILIKE 模式（转义 `%` / `_` / `\`）。 */
function likePattern(q: string | undefined): string | null {
  const trimmed = q?.trim();
  return trimmed === undefined ? null : `%${trimmed.replaceAll(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
}

/** 同意状态筛选 → WHERE 子句（未筛选取 `null`）。 */
function consentClause(consent: ListAdminAppAccountsInput["consent"]): SQL | null {
  if (consent === "granted") return sql`coalesce(x.consent_granted, 0) > 0`;
  if (consent === "revoked") return sql`coalesce(x.consent_revoked, 0) > 0`;
  if (consent === "none")
    return sql`(coalesce(x.consent_granted, 0) + coalesce(x.consent_revoked, 0)) = 0`;
  return null;
}

/** 策略集状态筛选 → WHERE 子句（未筛选取 `null`）。 */
function policyClause(policy: ListAdminAppAccountsInput["policy"]): SQL | null {
  if (policy === "active") return sql`x.policy_status = 'active'`;
  if (policy === "archived") return sql`x.policy_status = 'archived'`;
  if (policy === "none") return sql`x.policy_id IS NULL`;
  return null;
}

/**
 * 筛选条件 → WHERE 子句（不含游标，列表与计数共用）。
 *
 * @param input - 列表入参（忽略游标与分页）
 * @returns 用 `AND` 连接前的子句数组
 */
function filterClauses(input: ListAdminAppAccountsInput): SQL[] {
  const clauses: SQL[] = [sql`true`];
  const pattern = likePattern(input.q);
  if (pattern !== null) {
    // 用户 ID / 名称 / 邮箱（明文只在服务端参与匹配，返回前掩码）
    clauses.push(
      sql`(u.id ILIKE ${pattern} OR u.name ILIKE ${pattern} OR coalesce(u.email, '') ILIKE ${pattern})`,
    );
  }
  const consent = consentClause(input.consent);
  if (consent !== null) clauses.push(consent);
  const policy = policyClause(input.policy);
  if (policy !== null) clauses.push(policy);
  if (input.from) clauses.push(sql`u.created_at >= ${input.from.toISOString()}`);
  if (input.to) clauses.push(sql`u.created_at <= ${input.to.toISOString()}`);
  return clauses;
}

/**
 * 拼装 `FROM` + `WHERE`（列表与计数共用，避免两处漂移）。
 *
 * 身份字段来自 `users`，聚合字段来自 `user_admin_index`（触发器维护）。
 *
 * @param input - 列表入参（忽略游标与分页）
 * @returns `FROM ... WHERE ...` 片段
 */
function buildFromWhere(input: ListAdminAppAccountsInput): SQL {
  const where = sql.join(filterClauses(input), sql` AND `);

  return sql`
    FROM users AS u
    LEFT JOIN user_admin_index AS x ON x.user_id = u.id
    WHERE ${where}
  `;
}

/**
 * 游标谓词（keyset）：
 *
 * - `desc`：`< sortColumn OR sortColumn IS NULL OR (= sortColumn AND id <)`
 *   （`NULLS LAST` 段内只按 ID 继续）；
 * - `asc`：`> sortColumn OR (= sortColumn AND id >)`。
 *
 * @param sort - 排序字段
 * @param order - 排序方向
 * @param cursor - 游标
 * @returns 追加到 WHERE 的片段
 */
function buildCursorFilter(
  sort: AdminAccountSort,
  order: "asc" | "desc",
  cursor: { value: string | null; accountId: string },
): SQL {
  const column = SORT_COLUMNS[sort];
  const id = cursor.accountId;
  const value = cursor.value ?? undefined;
  if (value === undefined) {
    if (order === "desc") return sql`(${column} IS NULL AND u.id < ${id})`;
    return sql`(${column} IS NULL AND u.id > ${id})`;
  }
  if (order === "desc") {
    return sql`(${column} < ${value} OR ${column} IS NULL OR (${column} = ${value} AND u.id < ${id}))`;
  }
  return sql`(${column} > ${value} OR (${column} = ${value} AND u.id > ${id}))`;
}

/**
 * 列表查询（keyset 分页 + 三个聚合子查询）。
 *
 * @param input - 筛选、排序与分页
 * @returns 行、总数、是否截断与下一页游标
 */
export async function listAdminAppAccounts(
  input: ListAdminAppAccountsInput,
): Promise<ListAdminAppAccountsResult> {
  const client = input.client ?? db;
  const sort = SORT_COLUMNS[input.sort];
  const direction = input.order === "desc" ? sql`DESC` : sql`ASC`;
  const base = buildFromWhere(input);
  const tail =
    input.cursor === undefined
      ? sql``
      : sql` AND ${buildCursorFilter(input.sort, input.order, input.cursor)}`;

  const rows = await client.execute(sql`
    SELECT
      u.id AS "accountId",
      u.name AS "displayName",
      coalesce(regexp_replace(u.email, '^(.).*(@.*)$', '\\1***\\2'), '') AS "emailMasked",
      u.locale,
      u.timezone,
      coalesce(
        (SELECT acc.provider_id FROM accounts AS acc WHERE acc.user_id = u.id ORDER BY acc.created_at ASC LIMIT 1),
        'better-auth'
      ) AS "idpIssuer",
      u.last_auth_at AS "lastAuthAt",
      u.created_at AS "createdAt",
      coalesce(x.active_devices, 0)::int AS "activeDevices",
      coalesce(x.total_devices, 0)::int AS "totalDevices",
      x.policy_id AS "policyId",
      (SELECT r.name FROM rule_sets AS r WHERE r.policy_id = x.policy_id) AS "policyName",
      x.policy_status AS "policyStatus",
      coalesce(x.consent_granted, 0)::int AS "grantedConsents",
      coalesce(x.consent_revoked, 0)::int AS "revokedConsents",
      coalesce(x.consent_unset, 0)::int AS "unsetConsents"
    ${base}${tail}
    ORDER BY ${sort} ${direction} NULLS LAST, u.id ${direction}
    LIMIT ${input.limit + 1}
  `);

  const page = dbRows<RawAccountRow>(rows).map(normalizeAccountRow);
  const items = page.slice(0, input.limit);
  const last = items.at(-1);
  const counted = await countAdminAppAccounts(input, client);

  return {
    items,
    total: Math.min(counted, TOTAL_CAP),
    totalCapped: counted > TOTAL_CAP,
    nextCursor:
      page.length > input.limit && last !== undefined
        ? encodeCursor({
            v: 1,
            sort: input.sort,
            order: input.order,
            value: input.sort === "createdAt" ? last.createdAt : last.lastAuthAt,
            id: last.accountId,
          })
        : null,
  };
}

/**
 * 命中总数（内部 `LIMIT TOTAL_CAP + 1`，超封顶值即可判定截断）。
 *
 * @param input - 列表入参（忽略游标与分页）
 * @param client - 查询客户端
 * @returns 未截断的计数（可能为 `TOTAL_CAP + 1`）
 */
async function countAdminAppAccounts(
  input: ListAdminAppAccountsInput,
  client: AdminQueryClient,
): Promise<number> {
  const rows = await client.execute(sql`
    SELECT count(*)::int AS total
    FROM (
      SELECT 1 ${buildFromWhere(input)} LIMIT ${TOTAL_CAP + 1}
    ) AS capped
  `);
  const row = dbRows<{ total: number | string }>(rows)[0];
  return Number(row?.total ?? 0);
}

/**
 * 解析账号列表游标（含排序字段与方向的防串页校验）。
 *
 * @param token - 不透明游标
 * @param expected - 当前请求的排序字段与方向
 * @returns 载荷；格式非法或与当前排序不匹配返回 null
 */
export function parseAdminAccountCursor(
  token: string,
  expected: { sort: AdminAccountSort; order: "asc" | "desc" },
): { value: string | null; accountId: string } | null {
  const payload = tryDecodeCursor(token);
  if (payload === null) return null;
  const record = payload as Record<string, unknown>;
  const id = record.id;
  const value = record.value;
  const validParts = [
    record.v === 1,
    record.sort === expected.sort,
    record.order === expected.order,
  ];
  if (!validParts.every(Boolean)) return null;
  if (typeof id !== "string" || id.length === 0) return null;
  if (value !== null && (typeof value !== "string" || toIsoTimestamp(value) === null)) return null;
  return { value: typeof value === "string" ? value : null, accountId: id };
}
