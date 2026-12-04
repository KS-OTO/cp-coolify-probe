/**
 * 邮件网关每日额度 DAL。
 *
 * 并发安全模型：发送前在事务内锁住 `(gateway, provider, date)` 用量行，
 * 统计「已成功 + 在途预留」；未超限才写入预留。成功确认时 +1，失败释放。
 * 过期预留（进程崩溃/未知结果）按已发送保守记账，保证不超发。
 */
import "server-only";
import { sql } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";

/** 预留有效期（SMTP 单次最长约 25s，留足余量） */
export const RESERVATION_TTL_MS = 5 * 60_000;

/**
 * 尝试预留一个发送额度。
 *
 * @returns 预留 ID；额度已满返回 null
 */
export async function reserveGatewayQuota(input: {
  gatewayId: string;
  providerId: string;
  usageDate: string;
  dailyLimit: number;
  now?: Date;
  ttlMs?: number;
}): Promise<string | null> {
  const now = input.now ?? new Date();
  const nowSql = now.toISOString();
  const expiresAt = new Date(now.getTime() + (input.ttlMs ?? RESERVATION_TTL_MS));
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO email_gateway_daily_usage (gateway_id, provider_id, usage_date, sent_count)
      VALUES (${input.gatewayId}, ${input.providerId}, ${input.usageDate}, 0)
      ON CONFLICT DO NOTHING
    `);
    const locked = await tx.execute<{ sentCount: number }>(sql`
      SELECT sent_count AS "sentCount"
      FROM email_gateway_daily_usage
      WHERE gateway_id = ${input.gatewayId}
        AND provider_id = ${input.providerId}
        AND usage_date = ${input.usageDate}
      FOR UPDATE
    `);
    const expired = await tx.execute<{ id: string }>(sql`
      DELETE FROM email_gateway_usage_reservations
      WHERE gateway_id = ${input.gatewayId}
        AND provider_id = ${input.providerId}
        AND usage_date = ${input.usageDate}
        AND expires_at <= ${nowSql}
      RETURNING id
    `);
    if (expired.length > 0) {
      await tx.execute(sql`
        UPDATE email_gateway_daily_usage
        SET sent_count = sent_count + ${expired.length}, updated_at = now()
        WHERE gateway_id = ${input.gatewayId}
          AND provider_id = ${input.providerId}
          AND usage_date = ${input.usageDate}
      `);
    }

    const active = await tx.execute<{ count: number }>(sql`
      SELECT count(*)::int AS count
      FROM email_gateway_usage_reservations
      WHERE gateway_id = ${input.gatewayId}
        AND provider_id = ${input.providerId}
        AND usage_date = ${input.usageDate}
        AND expires_at > ${nowSql}
    `);
    const used = Number(locked[0]?.sentCount ?? 0) + expired.length + Number(active[0]?.count ?? 0);
    if (used >= input.dailyLimit) return null;

    const id = nanoid(21);
    await tx.execute(sql`
      INSERT INTO email_gateway_usage_reservations
        (id, gateway_id, provider_id, usage_date, expires_at)
      VALUES (${id}, ${input.gatewayId}, ${input.providerId}, ${input.usageDate}, ${expiresAt.toISOString()})
    `);
    return id;
  });
}

/** 确认成功：删除预留并 +1；预留已被过期清理时不重复计数。 */
export async function confirmGatewayQuota(reservationId: string): Promise<void> {
  await db.execute(sql`
    WITH deleted AS (
      DELETE FROM email_gateway_usage_reservations
      WHERE id = ${reservationId}
      RETURNING gateway_id, provider_id, usage_date
    )
    UPDATE email_gateway_daily_usage AS usage
    SET sent_count = usage.sent_count + 1, updated_at = now()
    FROM deleted
    WHERE usage.gateway_id = deleted.gateway_id
      AND usage.provider_id = deleted.provider_id
      AND usage.usage_date = deleted.usage_date
  `);
}

/** 释放失败尝试的预留（幂等）。 */
export async function releaseGatewayQuota(reservationId: string): Promise<void> {
  await db.execute(sql`
    DELETE FROM email_gateway_usage_reservations WHERE id = ${reservationId}
  `);
}

/** 读取某账号某日的成功数（管理端刷新用）。 */
export async function getGatewaySentCount(input: {
  gatewayId: string;
  providerId: string;
  usageDate: string;
}): Promise<number> {
  const rows = await db.execute<{ sentCount: number }>(sql`
    SELECT sent_count AS "sentCount"
    FROM email_gateway_daily_usage
    WHERE gateway_id = ${input.gatewayId}
      AND provider_id = ${input.providerId}
      AND usage_date = ${input.usageDate}
  `);
  return Number(rows[0]?.sentCount ?? 0);
}
