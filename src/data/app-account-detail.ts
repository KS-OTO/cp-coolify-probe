import { sql } from "drizzle-orm";

/**
 * APP 账号详情读取（A13）。
 *
 * 与 `src/data/app-accounts-admin.ts`（列表）拆开的理由：单文件 ≤ 500 行的项目约束，
 * 且详情查询的聚合面（设备 / 策略集 / 同意 / 通知 / 反馈 / 诊断 / v1 遗留身份）
 * 与列表聚合口径不同，独立成文便于逐条验收。
 */
import "server-only";

import type { AdminQueryClient } from "@/data/app-accounts-admin";
import { db } from "@/db";
import { dbRows, nullishString } from "@/db/rows";
import { displayText } from "@/lib/text";
import { toIsoTimestamp } from "@/lib/timestamp";

/** A13 详情页策略集摘要。 */
export interface AdminAccountPolicySummary {
  /** 策略集 ID */
  policyId: string;
  /** 策略集名称 */
  name: string;
  /** 状态（`active` / `archived`） */
  status: string;
  /** 策略对象版本号 */
  policyRevision: number;
  /** 条目版本号 */
  entriesRevision: number;
  /** 网络策略版本号 */
  networkPolicyRevision: number;
  /** 合并规范版本 */
  mergeSpecVersion: string;
  /** 最后更新时间 */
  updatedAt: string;
}

/** A13 详情页载荷。 */
export interface AdminAppAccountDetail {
  /** 账号基本信息（`casdoorSubSuffix` 为 sub 末 6 位，完整 sub 不出后台） */
  account: {
    /** 本地账号 ID */
    accountId: string;
    /** Casdoor 展示名 */
    displayName: string | null;
    /** 脱敏邮箱 */
    emailMasked: string;
    /** 语言偏好 */
    locale: string | null;
    /** 时区偏好 */
    timezone: string | null;
    /** IdP issuer 原始值 */
    idpIssuer: string;
    /** Casdoor sub 末 6 位 */
    casdoorSubSuffix: string;
    /** 最近认证时间 */
    lastAuthAt: string | null;
    /** 本地建档时间（ISO 8601） */
    createdAt: string;
    /** 最近更新时间（ISO 8601） */
    updatedAt: string;
  };
  /** 设备计数 */
  devices: { active: number; total: number };
  /** 防护配置（账号下最早建档的一条；无则 null） */
  policy: AdminAccountPolicySummary | null;
  /** 统计同意计数 */
  consent: { granted: number; revoked: number };
  /** 关联业务计数 */
  counts: { notificationUnread: number; feedbackOpen: number; diagnostics: number };
  /** v1 遗留 staff 身份（`accounts.account_id = casdoor_sub` 命中的 `user_id`） */
  legacyUserId: string | null;
}

/** 详情聚合查询（单次往返；六个 LATERAL 避免笛卡尔积）。 */
// oxlint-disable-next-line max-lines-per-function -- 单条聚合 SQL 是声明式结构，拆片会掩盖 LATERAL 子查询的归属
function buildAccountDetailQuery(accountId: string) {
  return sql`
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
      '' AS "casdoorSub",
      u.last_auth_at AS "lastAuthAt",
      u.created_at AS "createdAt",
      u.updated_at AS "updatedAt",
      dev.active_count::int AS "activeDevices",
      dev.total_count::int AS "totalDevices",
      pol.policy_id AS "policyId",
      pol.name AS "policyName",
      pol.status AS "policyStatus",
      pol.policy_revision AS "policyRevision",
      pol.entries_revision AS "entriesRevision",
      pol.network_policy_revision AS "networkPolicyRevision",
      pol.merge_spec_version AS "mergeSpecVersion",
      pol.updated_at AS "policyUpdatedAt",
      cons.granted_count::int AS "grantedConsents",
      cons.revoked_count::int AS "revokedConsents",
      note.unread_count::int AS "notificationUnread",
      fb.open_count::int AS "feedbackOpen",
      diag.total_count::int AS "diagnostics",
      NULL::text AS "legacyUserId"
    FROM users AS u
    LEFT JOIN LATERAL (
      SELECT
        count(*) FILTER (WHERE d.status = 'active') AS active_count,
        count(*) AS total_count
      FROM devices AS d
      WHERE d.account_id = u.id AND d.status <> 'removed'
    ) AS dev ON true
    LEFT JOIN LATERAL (
      SELECT
        r.policy_id, r.name, r.status, r.policy_revision, r.entries_revision,
        r.network_policy_revision, r.merge_spec_version, r.updated_at
      FROM rule_sets AS r
      WHERE r.account_id = u.id
      ORDER BY r.created_at ASC
      LIMIT 1
    ) AS pol ON true
    LEFT JOIN LATERAL (
      SELECT
        count(*) FILTER (WHERE s.state = 'granted') AS granted_count,
        count(*) FILTER (WHERE s.state = 'revoked') AS revoked_count
      FROM stats_consents AS s
      WHERE s.account_id = u.id
    ) AS cons ON true
    LEFT JOIN LATERAL (
      SELECT count(*) AS unread_count
      FROM app_notifications AS n
      WHERE n.account_id = u.id
        AND n.read = false
        AND n.expires_at > now()
    ) AS note ON true
    LEFT JOIN LATERAL (
      SELECT count(*) AS open_count
      FROM app_feedback AS f
      WHERE f.account_id = u.id AND f.status = 'received'
    ) AS fb ON true
    LEFT JOIN LATERAL (
      SELECT count(*) AS total_count
      FROM diagnostic_bundles AS b
      WHERE b.account_id = u.id
    ) AS diag ON true
    WHERE u.id = COALESCE(
      (SELECT l.user_id FROM app_account_legacy_ids AS l WHERE l.old_account_id = ${accountId} LIMIT 1),
      ${accountId}
    )
    LIMIT 1
  `;
}

/** 策略集摘要映射（`pol` LATERAL 无行时返回 `null`）。 */
function toPolicySummary(row: Record<string, unknown>): AdminAccountPolicySummary | null {
  const policyId = nullishString(row.policyId);
  if (policyId === null) return null;
  return {
    policyId,
    name: displayText(row.policyName ?? ""),
    status: displayText(row.policyStatus ?? "active"),
    policyRevision: Number(row.policyRevision ?? 0),
    entriesRevision: Number(row.entriesRevision ?? 0),
    networkPolicyRevision: Number(row.networkPolicyRevision ?? 0),
    mergeSpecVersion: displayText(row.mergeSpecVersion ?? "1"),
    updatedAt: toIsoTimestamp(row.policyUpdatedAt) ?? "",
  };
}

/** 账号主体字段（含 Casdoor sub 末 6 位，供人工核对身份源）。 */
function toAccountProfile(row: Record<string, unknown>): AdminAppAccountDetail["account"] {
  const casdoorSub = displayText(row.casdoorSub ?? "");
  return {
    accountId: displayText(row.accountId),
    displayName: nullishString(row.displayName),
    emailMasked: displayText(row.emailMasked ?? ""),
    locale: nullishString(row.locale),
    timezone: nullishString(row.timezone),
    idpIssuer: displayText(row.idpIssuer ?? ""),
    casdoorSubSuffix: casdoorSub.slice(-6),
    lastAuthAt: toIsoTimestamp(row.lastAuthAt),
    createdAt: toIsoTimestamp(row.createdAt) ?? "",
    updatedAt: toIsoTimestamp(row.updatedAt) ?? "",
  };
}

/** 聚合行 → 详情载荷。 */
function toAccountDetail(row: Record<string, unknown>): AdminAppAccountDetail {
  return {
    account: toAccountProfile(row),
    devices: { active: Number(row.activeDevices ?? 0), total: Number(row.totalDevices ?? 0) },
    policy: toPolicySummary(row),
    consent: {
      granted: Number(row.grantedConsents ?? 0),
      revoked: Number(row.revokedConsents ?? 0),
    },
    counts: {
      notificationUnread: Number(row.notificationUnread ?? 0),
      feedbackOpen: Number(row.feedbackOpen ?? 0),
      diagnostics: Number(row.diagnostics ?? 0),
    },
    legacyUserId: nullishString(row.legacyUserId),
  };
}

/**
 * 账号详情（A13）。
 *
 * 一次查询取回账号主记录 + 六个聚合（LATERAL 子查询，不产生笛卡尔积），
 * 避免按 tab 逐个请求造成 N+1；账号不存在返回 `null`（由 procedure 映射 `NOT_FOUND`）。
 *
 * @param accountId - 账号 ID
 * @param client - 查询客户端（测试注入；默认 `db`）
 * @returns 详情载荷或 `null`
 */
export async function getAdminAppAccount(
  accountId: string,
  client?: AdminQueryClient,
): Promise<AdminAppAccountDetail | null> {
  const queryClient = client ?? db;
  const rows = dbRows<Record<string, unknown>>(
    await queryClient.execute(buildAccountDetailQuery(accountId)),
  );

  const row = rows[0];
  return row === undefined ? null : toAccountDetail(row);
}

/**
 * 反查：用户 → APP 账号 ID。
 *
 * 身份收敛后 `users.id` 即业务账号 ID；保留函数名供现有调用方过渡。
 *
 * @param legacyUserId - `users.id`
 * @returns 同一用户 ID（无独立映射）
 */
export async function findAppAccountIdByLegacyUserId(
  legacyUserId: string,
  client?: AdminQueryClient,
): Promise<string | null> {
  const queryClient = client ?? db;
  const rows = dbRows<{ hasApp?: boolean }>(
    await queryClient.execute(sql`
    SELECT "has_app" AS "hasApp"
    FROM "user_admin_index"
    WHERE "user_id" = ${legacyUserId}
    LIMIT 1
  `),
  );
  return rows[0]?.hasApp === true ? legacyUserId : null;
}
