/**
 * 计费域数据访问（cp#181 P3）。
 *
 * - `subscription`：唯一用户外键 `users.id`；`(provider, provider_subscription_id)` 唯一。
 * - `payment_event`：`(provider, provider_event_id)` 唯一，webhook 重放幂等。
 * - `entitlement_projection`：由订阅派生，业务区只读；`resolveEntitlementTier`
 *   是调用方唯一入口。
 */
import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  entitlementProjection,
  paymentEvents,
  subscriptions,
  type SubscriptionStatus,
} from "@/db/schema/billing";
import { normalizeEntitlementTier, type EntitlementTier } from "@/lib/contract/entitlements";
import { prefixedId } from "@/lib/contract/id";

/** 订阅写入入参 */
export interface UpsertSubscriptionInput {
  userId: string;
  tier: EntitlementTier;
  status: SubscriptionStatus;
  periodStart: Date;
  periodEnd: Date;
  provider: string;
  providerSubscriptionId: string;
  cancelAtPeriodEnd?: boolean;
}

/** 订阅写入结果 */
export interface UpsertSubscriptionResult {
  id: string;
  created: boolean;
}

/**
 * 按 `(provider, providerSubscriptionId)` 幂等写订阅。
 *
 * @param input - 订阅字段
 * @returns 订阅 ID 与是否新建
 */
export async function upsertSubscription(
  input: UpsertSubscriptionInput,
): Promise<UpsertSubscriptionResult> {
  const [existing] = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.provider, input.provider),
        eq(subscriptions.providerSubscriptionId, input.providerSubscriptionId),
      ),
    )
    .limit(1);
  const now = new Date();
  if (existing) {
    await db
      .update(subscriptions)
      .set({
        userId: input.userId,
        tier: input.tier,
        status: input.status,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, existing.id));
    return { id: existing.id, created: false };
  }
  const id = prefixedId("subscription");
  await db.insert(subscriptions).values({
    id,
    userId: input.userId,
    tier: input.tier,
    status: input.status,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    provider: input.provider,
    providerSubscriptionId: input.providerSubscriptionId,
    cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
    createdAt: now,
    updatedAt: now,
  });
  return { id, created: true };
}

/** 支付事件写入入参 */
export interface RecordPaymentEventInput {
  userId?: string | null;
  provider: string;
  providerEventId: string;
  type: string;
  amount?: number;
  currency?: string;
  occurredAt: Date;
  payload?: Record<string, unknown>;
}

/** 支付事件写入结果 */
export interface RecordPaymentEventResult {
  id: string;
  replayed: boolean;
}

/**
 * 幂等写支付事件（webhook 重放返回既有行）。
 *
 * @param input - 事件字段
 * @returns 事件 ID 与是否重放
 */
export async function recordPaymentEvent(
  input: RecordPaymentEventInput,
): Promise<RecordPaymentEventResult> {
  const id = prefixedId("paymentEvent");
  const inserted = await db
    .insert(paymentEvents)
    .values({
      id,
      userId: input.userId ?? null,
      provider: input.provider,
      providerEventId: input.providerEventId,
      type: input.type,
      amount: input.amount ?? 0,
      currency: input.currency ?? "USD",
      occurredAt: input.occurredAt,
      payload: input.payload ?? {},
      createdAt: new Date(),
    })
    .onConflictDoNothing({
      target: [paymentEvents.provider, paymentEvents.providerEventId],
    })
    .returning({ id: paymentEvents.id });
  if (inserted[0]) return { id: inserted[0].id, replayed: false };
  const [existing] = await db
    .select({ id: paymentEvents.id })
    .from(paymentEvents)
    .where(
      and(
        eq(paymentEvents.provider, input.provider),
        eq(paymentEvents.providerEventId, input.providerEventId),
      ),
    )
    .limit(1);
  return { id: existing?.id ?? id, replayed: true };
}

/** 读取用户权益档位（投影缺失/过期回退 free） */
export async function getEntitlementTier(userId: string): Promise<EntitlementTier> {
  const [row] = await db
    .select({ tier: entitlementProjection.tier, validUntil: entitlementProjection.validUntil })
    .from(entitlementProjection)
    .where(eq(entitlementProjection.userId, userId))
    .limit(1);
  if (row?.validUntil && row.validUntil.getTime() <= Date.now()) return "free";
  return normalizeEntitlementTier(row?.tier);
}

/**
 * 业务侧唯一权益读取入口（异步，读 `entitlement_projection`）。
 *
 * @param userId - `users.id`
 * @returns 当前档位；投影缺失/过期回退 `free`
 */
export async function resolveEntitlementTier(userId: string): Promise<EntitlementTier> {
  return getEntitlementTier(userId);
}

/**
 * 由订阅重算权益投影（billing worker 在 webhook 事务后调用）。
 *
 * @param userId - 用户 ID
 * @returns 新档位
 */
export async function projectEntitlement(userId: string): Promise<EntitlementTier> {
  const [active] = await db
    .select({ tier: subscriptions.tier, periodEnd: subscriptions.periodEnd })
    .from(subscriptions)
    .where(
      and(eq(subscriptions.userId, userId), inArray(subscriptions.status, ["active", "past_due"])),
    )
    .orderBy(desc(subscriptions.periodEnd))
    .limit(1);
  const tier = normalizeEntitlementTier(active?.tier);
  const now = new Date();
  await db
    .insert(entitlementProjection)
    .values({
      userId,
      tier,
      source: active ? "subscription" : "default",
      validUntil: active?.periodEnd ?? null,
      revision: 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: entitlementProjection.userId,
      set: {
        tier,
        source: active ? "subscription" : "default",
        validUntil: active?.periodEnd ?? null,
        revision: sql`${entitlementProjection.revision} + 1`,
        updatedAt: now,
      },
    });
  return tier;
}
