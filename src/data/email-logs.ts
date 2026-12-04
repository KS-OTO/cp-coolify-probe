/**
 * 邮件投递日志 DAL（与 SMTP 供应商配置解耦，控制单文件行数）。
 *
 * @remarks 仅限服务端调用
 */
import "server-only";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { emailDeliveryLogs } from "@/db/schema/email";
import { decryptEmailSecret } from "@/lib/email/crypto";
import type {
  EmailDeliverySource,
  EmailDeliveryStatus,
  EmailScenarioKey,
} from "@/lib/email/domain";

/** 投递日志写入入参（仅允许字段，禁止明文收件人） */
export interface InsertEmailDeliveryLogInput {
  source: EmailDeliverySource;
  sourceId?: string;
  providerId?: string;
  /** 网关路由决策上下文 */
  gatewayId?: string;
  priority?: number;
  attemptNo?: number;
  providerNameSnapshot?: string;
  durationMs?: number;
  scenario: EmailScenarioKey;
  recipientHash: string;
  status: EmailDeliveryStatus;
  messageId?: string;
  errorCode?: string;
}

/**
 * 写入投递日志。
 *
 * @param input - 日志字段
 */
export async function insertEmailDeliveryLog(input: InsertEmailDeliveryLogInput): Promise<void> {
  await db.insert(emailDeliveryLogs).values({ id: nanoid(21), ...input });
}

/**
 * 分页读取投递日志（新→旧）。
 *
 * @param params - 分页与状态筛选
 * @returns 当前页与总数
 */
export async function listEmailDeliveryLogs(params: {
  page: number;
  pageSize: number;
  status?: EmailDeliveryStatus;
}) {
  const where = params.status ? eq(emailDeliveryLogs.status, params.status) : undefined;
  const [items, total] = await Promise.all([
    db
      .select()
      .from(emailDeliveryLogs)
      .where(where)
      .orderBy(desc(emailDeliveryLogs.createdAt))
      .limit(params.pageSize)
      .offset((params.page - 1) * params.pageSize),
    db.$count(emailDeliveryLogs, where),
  ]);
  return { items, total };
}

/** 投递轨迹状态（outbox 状态与 SMTP 结果统一展示口径）。 */
export type EmailTrailStatus = "pending" | "processing" | "accepted" | "failed" | "dead";

/** 列表筛选状态；attention = 重试中 + 死信 + 单次失败 */
export type EmailTrailFilterStatus = EmailTrailStatus | "attention";

/** 投递轨迹行：outbox 事件为主，关联最近一次 SMTP 投递结果。 */
export interface EmailTrailRow {
  id: string;
  /** 逻辑投递 ID（时间线聚合键；外发日志缺少 outbox 事件时为其自身 source_id） */
  sourceId: string;
  source: string;
  scenario: EmailScenarioKey;
  status: EmailTrailStatus;
  attempts: number;
  errorCode: string | null;
  providerId: string | null;
  providerName: string | null;
  messageId: string | null;
  /** 收件人邮箱（由事件密文解密；仅有 delivery log 的历史行无法还原） */
  recipient: string | null;
  createdAt: Date;
  sentAt: Date | null;
  availableAt: Date | null;
}

/** 投递轨迹筛选（服务端过滤 + 分页）。 */
export interface EmailTrailQuery {
  page: number;
  pageSize: number;
  status?: EmailTrailFilterStatus | undefined;
  scenario?: EmailScenarioKey | undefined;
  providerId?: string | undefined;
  keyword?: string | undefined;
  createdFrom?: Date | undefined;
  createdTo?: Date | undefined;
}

/** 时间线尝试行（一次 SMTP 尝试或额度跳过）。 */
export interface EmailDeliveryAttemptRow {
  id: string;
  providerId: string | null;
  providerName: string | null;
  priority: number | null;
  attemptNo: number | null;
  status: EmailDeliveryStatus;
  errorCode: string | null;
  messageId: string | null;
  durationMs: number | null;
  createdAt: Date;
}

/** 读取一条逻辑投递的全部尝试（按时间升序，供详情时间线）。 */
export async function listEmailDeliveryAttempts(
  source: EmailDeliverySource,
  sourceId: string,
): Promise<EmailDeliveryAttemptRow[]> {
  return db
    .select({
      id: emailDeliveryLogs.id,
      providerId: emailDeliveryLogs.providerId,
      providerName: emailDeliveryLogs.providerNameSnapshot,
      priority: emailDeliveryLogs.priority,
      attemptNo: emailDeliveryLogs.attemptNo,
      status: emailDeliveryLogs.status,
      errorCode: emailDeliveryLogs.errorCode,
      messageId: emailDeliveryLogs.messageId,
      durationMs: emailDeliveryLogs.durationMs,
      createdAt: emailDeliveryLogs.createdAt,
    })
    .from(emailDeliveryLogs)
    .where(and(eq(emailDeliveryLogs.source, source), eq(emailDeliveryLogs.sourceId, sourceId)))
    .orderBy(asc(emailDeliveryLogs.createdAt));
}

/**
 * 统一投递轨迹：better-auth outbox 事件 + 最近一次 delivery log。
 *
 * 为什么不是直接列 `email_delivery_logs`：outbox 的 `pending/processing/dead`
 * 事件可能根本没有 delivery log（未领取/坏载荷），只列 logs 会让“邮件没发出去”
 * 查无此件；本查询以事件为主表，logs 仅补充 provider/messageId/错误。
 * 其它来源（无对应 outbox 事件）仍按 delivery log 展示。
 */
// oxlint-disable-next-line complexity, max-lines-per-function -- 统一 outbox+delivery 轨迹查询与计数共用同一 CTE，拆分会复制 SQL 并引入漂移
export async function listEmailDeliveryTrail(
  params: EmailTrailQuery,
): Promise<{ items: EmailTrailRow[]; total: number }> {
  const conditions: SQL[] = [];
  if (params.status === "attention") {
    conditions.push(
      sql`(trail.status IN ('failed', 'dead') OR (trail.status = 'pending' AND trail.attempts > 0))`,
    );
  } else if (params.status) {
    conditions.push(sql`trail.status = ${params.status}`);
  }
  if (params.scenario) conditions.push(sql`trail.scenario = ${params.scenario}`);
  if (params.providerId === "none") {
    conditions.push(sql`trail.provider_id IS NULL`);
  } else if (params.providerId) {
    conditions.push(sql`trail.provider_id = ${params.providerId}`);
  }
  // postgres.js 对原生 Date 插值在 Bun 下会抛 ERR_INVALID_ARG_TYPE；与 outbox 查询一致用 ISO 字符串。
  if (params.createdFrom) {
    conditions.push(sql`trail.created_at >= ${params.createdFrom.toISOString()}`);
  }
  if (params.createdTo) {
    conditions.push(sql`trail.created_at <= ${params.createdTo.toISOString()}`);
  }
  if (params.keyword) {
    const raw = params.keyword.trim().replace(/^<|>$/g, "");
    const escaped = raw.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    conditions.push(
      sql`(trail.message_id ILIKE ${pattern} ESCAPE '\\' OR trail.error_code ILIKE ${pattern} ESCAPE '\\' OR trail.id = ${raw})`,
    );
  }
  const where = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
  const [rows, totalRows] = await Promise.all([
    db.execute(sql<EmailTrailRow>`
      WITH latest_log AS (
        SELECT DISTINCT ON (source, source_id)
          source, source_id, provider_id, status, error_code, message_id, created_at
        FROM email_delivery_logs
        WHERE source_id IS NOT NULL
        ORDER BY source, source_id, created_at DESC
      ), trail AS (
        SELECT
          e.id, e.id AS source_id, e.source, e.scenario,
          CASE e.status WHEN 'sent' THEN 'accepted' ELSE e.status END AS status,
          e.attempts,
          COALESCE(l.error_code, e.last_error_code) AS error_code,
          e.created_at,
          GREATEST(e.created_at, COALESCE(e.sent_at, e.created_at), COALESCE(l.created_at, e.created_at)) AS last_activity_at,
          e.sent_at,
          e.available_at AS "availableAt",
          l.provider_id,
          l.message_id,
          e.recipient_encrypted
        FROM auth_email_events e
        LEFT JOIN latest_log l ON l.source = e.source AND l.source_id = e.id
        UNION ALL
        SELECT
          l.id, COALESCE(l.source_id, l.id) AS source_id, l.source, l.scenario, l.status, 1, l.error_code, l.created_at,
          l.created_at AS last_activity_at,
          CASE WHEN l.status = 'accepted' THEN l.created_at ELSE NULL END,
          NULL::timestamptz,
          l.provider_id, l.message_id, NULL::text AS recipient_encrypted
        FROM email_delivery_logs l
        WHERE NOT EXISTS (
          SELECT 1 FROM auth_email_events e WHERE e.source = l.source AND e.id = l.source_id
        )
      )
      SELECT trail.*, trail.source_id AS "sourceId", p.name AS "providerName"
      FROM trail
      LEFT JOIN email_providers p ON p.id = trail.provider_id
      ${where}
      ORDER BY trail.last_activity_at DESC, trail.id DESC
      LIMIT ${params.pageSize} OFFSET ${(params.page - 1) * params.pageSize}
    `),
    db.execute(sql<{ value: number }>`
      WITH latest_log AS (
        SELECT DISTINCT ON (source, source_id)
          source, source_id, provider_id, status, error_code, message_id, created_at
        FROM email_delivery_logs
        WHERE source_id IS NOT NULL
        ORDER BY source, source_id, created_at DESC
      ), trail AS (
        SELECT
          e.id, e.id AS source_id, e.source, e.scenario,
          CASE e.status WHEN 'sent' THEN 'accepted' ELSE e.status END AS status,
          e.attempts,
          COALESCE(l.error_code, e.last_error_code) AS error_code,
          e.created_at,
          GREATEST(e.created_at, COALESCE(e.sent_at, e.created_at), COALESCE(l.created_at, e.created_at)) AS last_activity_at,
          e.sent_at,
          e.available_at AS "availableAt",
          l.provider_id,
          l.message_id,
          e.recipient_encrypted
        FROM auth_email_events e
        LEFT JOIN latest_log l ON l.source = e.source AND l.source_id = e.id
        UNION ALL
        SELECT
          l.id, COALESCE(l.source_id, l.id) AS source_id, l.source, l.scenario, l.status, 1, l.error_code, l.created_at,
          l.created_at AS last_activity_at,
          CASE WHEN l.status = 'accepted' THEN l.created_at ELSE NULL END,
          NULL::timestamptz,
          l.provider_id, l.message_id, NULL::text AS recipient_encrypted
        FROM email_delivery_logs l
        WHERE NOT EXISTS (
          SELECT 1 FROM auth_email_events e WHERE e.source = l.source AND e.id = l.source_id
        )
      )
      SELECT count(*)::int AS value FROM trail ${where}
    `),
  ]);
  const total = Number(dbRows<{ value?: number }>(totalRows)[0]?.value ?? 0);
  const decrypted = await Promise.all(
    dbRows<EmailTrailRow & { recipient_encrypted: string | null }>(rows).map(
      async ({ recipient_encrypted, ...row }) => ({
        ...row,
        recipient: recipient_encrypted
          ? await decryptEmailSecret(
              recipient_encrypted,
              `auth-email-event:${row.id}:recipient`,
            ).catch(() => null)
          : null,
      }),
    ),
  );
  return { items: decrypted, total };
}
