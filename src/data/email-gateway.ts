/**
 * 邮件网关 DAL：网关设置、路由规则、路由连接读取。
 *
 * 勾选语义 = `email_gateway_routes` 存在一行；账号自身没有启用态。
 */
/* oxlint-disable no-await-in-loop -- 账号必须按优先级逐条解密尝试，不可并发 */
/* oxlint-disable no-await-in-loop -- 逐条解密以跳过损坏凭据 */
/* oxlint-disable no-await-in-loop -- 逐条解密以跳过损坏凭据的账号 */
import "server-only";
import { and, asc, eq, gt, sql, type SQL } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";
import {
  emailGatewayDailyUsage,
  emailGatewayRoutes,
  emailGateways,
  emailProviders,
} from "@/db/schema/email";
import { decryptEmailSecret } from "@/lib/email/crypto";
import type { EmailManagementSource } from "@/lib/email/domain";
import { formatGatewayUsageDate } from "@/lib/email/gateway-time";

/** 全局单例网关 ID */
export const DEFAULT_GATEWAY_ID = "default";

/** 默认每日上限 */
export const DEFAULT_DAILY_LIMIT = 300;

/** 网关设置（管理端展示） */
export interface EmailGatewaySettings {
  id: string;
  timezone: string;
}

/** 路由行（管理端） */
export interface EmailGatewayRouteView {
  id: string;
  providerId: string;
  providerName: string;
  providerHost: string;
  fromAddress: string;
  priority: number;
  dailyLimit: number;
  maxRetries: number;
  sentToday: number;
}

/** 路由连接（发送面；密码仅内存存在） */
export interface EmailGatewayRouteConnection extends EmailGatewayRouteView {
  gatewayId: string;
  timezone: string;
  sourceId: EmailManagementSource;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  replyTo: string | null;
}

/** 保存路由入参 */
export interface SaveGatewayRouteInput {
  providerId: string;
  priority: number;
  dailyLimit: number;
  maxRetries: number;
}

const routeProjection = {
  id: emailGatewayRoutes.id,
  providerId: emailGatewayRoutes.providerId,
  providerName: emailProviders.name,
  providerHost: emailProviders.host,
  fromAddress: emailProviders.fromAddress,
  priority: emailGatewayRoutes.priority,
  dailyLimit: emailGatewayRoutes.dailyLimit,
  maxRetries: emailGatewayRoutes.maxRetries,
  sentToday: sql<number>`COALESCE(${emailGatewayDailyUsage.sentCount}, 0)::int`,
};

/** 读取网关设置；未初始化时返回默认值（迁移会插入单例行）。 */
export async function getEmailGatewaySettings(): Promise<EmailGatewaySettings> {
  const [row] = await db
    .select({ id: emailGateways.id, timezone: emailGateways.timezone })
    .from(emailGateways)
    .where(eq(emailGateways.id, DEFAULT_GATEWAY_ID))
    .limit(1);
  return row ?? { id: DEFAULT_GATEWAY_ID, timezone: "UTC" };
}

/** 列出网关路由（按优先级升序，含今日成功数）。 */
export async function listEmailGatewayRoutes(now = new Date()): Promise<EmailGatewayRouteView[]> {
  const settings = await getEmailGatewaySettings();
  const usageDate = formatGatewayUsageDate(now, settings.timezone);
  return db
    .select(routeProjection)
    .from(emailGatewayRoutes)
    .innerJoin(emailProviders, eq(emailProviders.id, emailGatewayRoutes.providerId))
    .leftJoin(
      emailGatewayDailyUsage,
      and(
        eq(emailGatewayDailyUsage.gatewayId, emailGatewayRoutes.gatewayId),
        eq(emailGatewayDailyUsage.providerId, emailGatewayRoutes.providerId),
        eq(emailGatewayDailyUsage.usageDate, usageDate),
      ),
    )
    .where(eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID))
    .orderBy(asc(emailGatewayRoutes.priority));
}

/**
 * 保存网关：更新时区并整体替换路由（事务 + 网关行锁）。
 *
 * @param input - 时区与路由集合
 */
export async function saveEmailGateway(input: {
  timezone: string;
  routes: readonly SaveGatewayRouteInput[];
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  await db.transaction(async (tx) => {
    // 锁网关单例行，避免两个管理员并发替换路由
    const locked = await tx.execute<{ timezone: string }>(sql`
      SELECT timezone FROM email_gateways WHERE id = ${DEFAULT_GATEWAY_ID} FOR UPDATE
    `);
    // 时区变更会切换记账日期：把当日用量并入新日期，避免额度“归零”而超发
    const oldTimezone = locked[0]?.timezone ?? "UTC";
    const oldDate = formatGatewayUsageDate(now, oldTimezone);
    const newDate = formatGatewayUsageDate(now, input.timezone);
    if (oldDate !== newDate) {
      // 先迁移在途预留：reservation 对 usage 有 ON DELETE CASCADE，后迁移会被级联删空
      await tx.execute(sql`
        UPDATE email_gateway_usage_reservations
        SET usage_date = ${newDate}
        WHERE gateway_id = ${DEFAULT_GATEWAY_ID} AND usage_date = ${oldDate}
      `);
      await tx.execute(sql`
        WITH moved AS (
          DELETE FROM email_gateway_daily_usage
          WHERE gateway_id = ${DEFAULT_GATEWAY_ID} AND usage_date = ${oldDate}
          RETURNING provider_id, sent_count
        ), summed AS (
          SELECT provider_id, SUM(sent_count)::int AS sent_count
          FROM moved
          GROUP BY provider_id
        )
        INSERT INTO email_gateway_daily_usage
          (gateway_id, provider_id, usage_date, sent_count)
        SELECT ${DEFAULT_GATEWAY_ID}, provider_id, ${newDate}, sent_count
        FROM summed
        ON CONFLICT (gateway_id, provider_id, usage_date)
        DO UPDATE SET sent_count = email_gateway_daily_usage.sent_count + EXCLUDED.sent_count,
          updated_at = now()
      `);
    }
    await tx
      .update(emailGateways)
      .set({ timezone: input.timezone, updatedAt: now })
      .where(eq(emailGateways.id, DEFAULT_GATEWAY_ID));
    await tx.delete(emailGatewayRoutes).where(eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID));
    if (input.routes.length === 0) return;
    await tx.insert(emailGatewayRoutes).values(
      input.routes.map((route) => ({
        id: nanoid(21),
        gatewayId: DEFAULT_GATEWAY_ID,
        providerId: route.providerId,
        priority: route.priority,
        dailyLimit: route.dailyLimit,
        maxRetries: route.maxRetries,
      })),
    );
  });
}

/** 读取路由连接时是否跳过解密失败的账号（发送面故障切换用）。 */
interface RouteConnectionOptions {
  skipUndecryptable?: boolean;
}

/** 读取一条路由连接（含解密密码）。 */
async function getRouteConnection(
  where: SQL | undefined,
  options: RouteConnectionOptions = {},
): Promise<EmailGatewayRouteConnection | null> {
  const rows = await db
    .select({
      id: emailGatewayRoutes.id,
      providerId: emailGatewayRoutes.providerId,
      providerName: emailProviders.name,
      providerHost: emailProviders.host,
      fromAddress: emailProviders.fromAddress,
      priority: emailGatewayRoutes.priority,
      dailyLimit: emailGatewayRoutes.dailyLimit,
      maxRetries: emailGatewayRoutes.maxRetries,
      sentToday: sql<number>`0`,
      gatewayId: emailGatewayRoutes.gatewayId,
      timezone: emailGateways.timezone,
      sourceId: emailProviders.sourceId,
      port: emailProviders.port,
      secure: emailProviders.secure,
      username: emailProviders.username,
      passwordEncrypted: emailProviders.passwordEncrypted,
      fromName: emailProviders.fromName,
      replyTo: emailProviders.replyTo,
    })
    .from(emailGatewayRoutes)
    .innerJoin(emailGateways, eq(emailGateways.id, emailGatewayRoutes.gatewayId))
    .innerJoin(emailProviders, eq(emailProviders.id, emailGatewayRoutes.providerId))
    .where(where)
    .orderBy(asc(emailGatewayRoutes.priority))
    .limit(options.skipUndecryptable ? 100 : 1);
  let decryptFailed = false;
  for (const row of rows) {
    const { passwordEncrypted, ...connection } = row;
    try {
      return {
        ...connection,
        password: await decryptEmailSecret(
          passwordEncrypted,
          `email-provider:${connection.providerId}:password`,
        ),
      };
    } catch {
      if (!options.skipUndecryptable) throw new Error("EMAIL_CREDENTIAL_DECRYPT_FAILED");
      // 凭据损坏的账号不可用：跳过并继续尝试下一优先级
      decryptFailed = true;
    }
  }
  if (decryptFailed) throw new Error("EMAIL_CREDENTIAL_DECRYPT_FAILED");
  return null;
}

/** 按优先级读取路由连接（跳过凭据损坏的账号，保证故障切换不断链）。 */
export async function getGatewayRouteByPriority(
  priority: number,
): Promise<EmailGatewayRouteConnection | null> {
  return getRouteConnection(
    and(
      eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID),
      eq(emailGatewayRoutes.priority, priority),
    ),
    { skipUndecryptable: true },
  );
}

/** 读取优先级大于给定值的下一条可用路由（跳过凭据损坏的账号）。 */
export async function getNextGatewayRouteAfter(
  priority: number,
): Promise<EmailGatewayRouteConnection | null> {
  return getRouteConnection(
    and(
      eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID),
      gt(emailGatewayRoutes.priority, priority),
    ),
    { skipUndecryptable: true },
  );
}

/** 读取指定账号在网关中的路由（测试发送按该账号额度计数）。 */
export async function getGatewayRouteForProvider(
  providerId: string,
): Promise<EmailGatewayRouteConnection | null> {
  return getRouteConnection(
    and(
      eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID),
      eq(emailGatewayRoutes.providerId, providerId),
    ),
  );
}

/** 读取首条可用路由（跳过凭据损坏的账号）。 */
export async function getFirstGatewayRoute(): Promise<EmailGatewayRouteConnection | null> {
  return getRouteConnection(eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID), {
    skipUndecryptable: true,
  });
}

/** 是否存在指定来源的可投递路由（能力面用）。 */
export async function hasGatewayRouteForSource(sourceId: EmailManagementSource): Promise<boolean> {
  const [row] = await db
    .select({ id: emailGatewayRoutes.id })
    .from(emailGatewayRoutes)
    .innerJoin(emailProviders, eq(emailProviders.id, emailGatewayRoutes.providerId))
    .where(
      and(
        eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID),
        eq(emailProviders.sourceId, sourceId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** 账号是否被网关勾选（删除保护）。 */
export async function isProviderInGateway(providerId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: emailGatewayRoutes.id })
    .from(emailGatewayRoutes)
    .where(eq(emailGatewayRoutes.providerId, providerId))
    .limit(1);
  return Boolean(row);
}

/** 账号 → 路由优先级映射（账号页徽标）。 */
export async function listProviderGatewayPriorities(): Promise<Map<string, number>> {
  const rows = await db
    .select({ providerId: emailGatewayRoutes.providerId, priority: emailGatewayRoutes.priority })
    .from(emailGatewayRoutes)
    .where(eq(emailGatewayRoutes.gatewayId, DEFAULT_GATEWAY_ID));
  return new Map(rows.map((row) => [row.providerId, row.priority]));
}
