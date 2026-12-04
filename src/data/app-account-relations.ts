/**
 * A13 详情页关联查询（统计同意 / 最近活动）。
 *
 * 与 `app-account-detail.ts` 同属只读观测面；分页与聚合均在 SQL 侧完成，
 * 避免把整账号的设备或反馈拉进内存后再裁剪。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { toIsoTimestamp } from "@/lib/timestamp";

/** 本模块使用的最小查询客户端接口（`db` 与事务皆满足）。 */
export interface AccountRelationsQueryClient {
  /** 执行原生 SQL（drizzle `db.execute` 契约：返回行数组） */
  execute: (query: SQL) => Promise<unknown>;
}

/** 统计同意行。 */
export interface AdminConsentRow {
  /** 设备 ID */
  deviceId: string;
  /** 设备名 */
  deviceName: string | null;
  /** `granted` / `revoked` */
  state: string;
  /** 同意代次 */
  consentEpoch: number;
  /** 同意时生效的隐私政策版本 */
  policyVersion: string;
  /** 同意版本（撤回重授递增） */
  consentVersion: string;
  /** 授权时间 */
  consentedAt: string | null;
  /** 撤回时间（ISO 8601） */
  revokedAt: string | null;
  /** 最近变更时间（ISO 8601） */
  updatedAt: string;
}

/** 通知摘要行。 */
export interface AdminActivityNotification {
  /** 通知 ID */
  notificationId: string;
  /** 通知类型 */
  kind: string;
  /** 标题 messageKey */
  titleKey: string;
  /** 级别 */
  severity: string;
  /** 是否已读 */
  read: boolean;
  /** 创建时间 */
  createdAt: string;
}

/** 反馈摘要行。 */
export interface AdminActivityFeedback {
  /** 反馈 ID */
  feedbackId: string;
  /** 分类 */
  category: string;
  /** 处理状态 */
  status: string;
  /** 提交时间 */
  createdAt: string;
}

/** 账号最近活动。 */
export interface AdminAccountActivity {
  /** 最近通知（≤10） */
  notifications: AdminActivityNotification[];
  /** 最近反馈（≤5） */
  feedback: AdminActivityFeedback[];
}

/** 通知摘要上限（运营扫一眼即可，不做翻页）。 */
const ACTIVITY_NOTIFICATION_LIMIT = 10;

/** 反馈摘要上限。 */
const ACTIVITY_FEEDBACK_LIMIT = 5;

/** 反馈摘要硬上限（契约 `limit` 上限 20）。 */
const ACTIVITY_FEEDBACK_HARD_LIMIT = 20;

/**
 * 列出账号下已表态设备的统计同意。
 *
 * @param input - 账号与查询客户端
 * @returns 同意行（按最近变更倒序）
 */
export async function listAdminAccountConsents(input: {
  accountId: string;
  client?: AccountRelationsQueryClient | undefined;
}): Promise<AdminConsentRow[]> {
  const runner = input.client ?? db;
  const query = sql`
    SELECT
      c.device_id AS "deviceId",
      d.name AS "deviceName",
      c.state AS "state",
      c.consent_epoch AS "consentEpoch",
      c.policy_version AS "policyVersion",
      c.consent_version AS "consentVersion",
      c.consented_at AS "consentedAt",
      c.revoked_at AS "revokedAt",
      c.updated_at AS "updatedAt"
    FROM stats_consents AS c
    LEFT JOIN devices AS d ON d.device_id = c.device_id
    WHERE c.account_id = ${input.accountId}
    ORDER BY c.updated_at DESC, c.device_id DESC
  `;

  const rows = dbRows<AdminConsentRow>(await runner.execute(query));
  return rows.map((row) => ({
    ...row,
    consentedAt: toIsoTimestamp(row.consentedAt),
    revokedAt: toIsoTimestamp(row.revokedAt),
    updatedAt: toIsoTimestamp(row.updatedAt) ?? "",
  }));
}

/**
 * 读取账号最近通知与反馈摘要。
 *
 * @param input - 账号与查询客户端
 * @returns 通知（未过期，≤10）与反馈（≤5）
 */
export async function getAdminAccountActivity(input: {
  accountId: string;
  /** 反馈摘要条数上限（1~20，默认 5） */
  feedbackLimit?: number | undefined;
  client?: AccountRelationsQueryClient | undefined;
}): Promise<AdminAccountActivity> {
  const feedbackLimit = Math.min(
    Math.max(input.feedbackLimit ?? ACTIVITY_FEEDBACK_LIMIT, 1),
    ACTIVITY_FEEDBACK_HARD_LIMIT,
  );
  const runner = input.client ?? db;
  const notificationQuery = sql`
    SELECT
      n.id AS "notificationId",
      n.kind AS "kind",
      n.title_key AS "titleKey",
      n.severity AS "severity",
      n.read AS "read",
      n.created_at AS "createdAt"
    FROM app_notifications AS n
    WHERE n.account_id = ${input.accountId} AND n.expires_at > now()
    ORDER BY n.created_at DESC
    LIMIT ${ACTIVITY_NOTIFICATION_LIMIT}
  `;
  const feedbackQuery = sql`
    SELECT
      f.id AS "feedbackId",
      f.category AS "category",
      f.status AS "status",
      f.created_at AS "createdAt"
    FROM app_feedback AS f
    WHERE f.account_id = ${input.accountId}
    ORDER BY f.created_at DESC
    LIMIT ${feedbackLimit}
  `;

  const [notificationRows, feedbackRows] = await Promise.all([
    runner.execute(notificationQuery).then((rows) => dbRows<AdminActivityNotification>(rows)),
    runner.execute(feedbackQuery).then((rows) => dbRows<AdminActivityFeedback>(rows)),
  ]);

  return {
    notifications: notificationRows.map((row) => ({
      ...row,
      createdAt: toIsoTimestamp(row.createdAt) ?? "",
    })),
    feedback: feedbackRows.map((row) => ({
      ...row,
      createdAt: toIsoTimestamp(row.createdAt) ?? "",
    })),
  };
}
