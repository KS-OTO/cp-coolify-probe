/**
 * 订阅取消 outbox（billing worker / 删号编排）。
 *
 * 从 `billing.ts` 拆出以控制单文件复杂度；职责：
 * - 与删号事务同客户端入队；
 * - `FOR UPDATE SKIP LOCKED` 认领；
 * - 指数退避/人工复核/僵死回收。
 */
import "server-only";
import { and, eq, inArray, lt, sql } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { subscriptionCancelJobs, subscriptions } from "@/db/schema/billing";
import { prefixedId } from "@/lib/contract/id";

/** 订阅取消入队（与删号事务同客户端时保证原子） */
export interface EnqueueSubscriptionCancelInput {
  /** `subscription.id` */
  subscriptionId: string;
  /** 支付供应商 */
  provider: string;
  /** 供应商订阅 ID */
  providerSubscriptionId: string;
}

/**
 * 写入订阅取消 outbox（幂等：同一订阅只保留一个未完成任务）。
 *
 * @param input - 订阅与供应商标识
 * @param client - 可选事务句柄（删号事务内传入）
 */
export async function enqueueSubscriptionCancel(
  input: EnqueueSubscriptionCancelInput,
  client?: DbClient,
): Promise<void> {
  await resolveClient(client)
    .insert(subscriptionCancelJobs)
    .values({
      id: prefixedId("subscriptionCancelJob"),
      subscriptionId: input.subscriptionId,
      provider: input.provider,
      providerSubscriptionId: input.providerSubscriptionId,
      status: "pending",
      nextAttemptAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoNothing();
}

/** worker 认领到的取消任务 */
export interface SubscriptionCancelJob {
  /** 任务 ID */
  id: string;
  /** 支付供应商 */
  provider: string;
  /** 供应商订阅 ID */
  providerSubscriptionId: string;
  /** 已尝试次数（含本次） */
  attempts: number;
}

/**
 * 认领一条到期任务（`FOR UPDATE SKIP LOCKED`，多副本安全）。
 *
 * @param workerId - worker 标识
 * @returns 任务或 null（无到期任务）
 */
export async function claimSubscriptionCancelJob(
  workerId: string,
): Promise<SubscriptionCancelJob | null> {
  const rows = dbRows<{
    id: string;
    provider: string;
    providerSubscriptionId: string;
    attempts: number;
  }>(
    await db.execute(sql`
    WITH candidate AS (
      SELECT "id" FROM "subscription_cancel_job"
      WHERE "status" = 'pending' AND "next_attempt_at" <= now()
      ORDER BY "next_attempt_at" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "subscription_cancel_job" AS j
    SET "status" = 'processing',
        "attempts" = j."attempts" + 1,
        "claimed_by" = ${workerId},
        "updated_at" = now()
    FROM candidate
    WHERE j."id" = candidate."id"
    RETURNING j."id", j."provider", j."provider_subscription_id" AS "providerSubscriptionId", j."attempts"
  `),
  );
  return rows[0] ?? null;
}

/** 取消任务完成结果 */
export type SubscriptionCancelOutcome =
  | { status: "succeeded" }
  | { status: "manual_review"; reason: string }
  | { status: "retry"; error: string };

/**
 * 回写任务结果；重试按 1m→2m→…→1h 退避，8 次后转 failed。
 *
 * @param job - 已认领任务
 * @param outcome - 供应商适配器结果
 */
export async function finishSubscriptionCancelJob(
  job: SubscriptionCancelJob,
  outcome: SubscriptionCancelOutcome,
): Promise<void> {
  const now = new Date();
  const nextAttemptAt =
    outcome.status === "retry"
      ? new Date(now.getTime() + Math.min(3_600_000, 60_000 * 2 ** Math.max(0, job.attempts - 1)))
      : now;
  const status =
    outcome.status === "succeeded"
      ? "succeeded"
      : outcome.status === "manual_review"
        ? "manual_review"
        : job.attempts >= 8
          ? "failed"
          : "pending";
  await db
    .update(subscriptionCancelJobs)
    .set({
      status,
      nextAttemptAt,
      lastError:
        outcome.status === "succeeded"
          ? null
          : outcome.status === "manual_review"
            ? outcome.reason.slice(0, 500)
            : outcome.error.slice(0, 500),
      updatedAt: now,
    })
    .where(eq(subscriptionCancelJobs.id, job.id));
}

/**
 * 回收僵死 processing 任务（worker 崩溃兜底）。
 *
 * @param staleBefore - 早于该时刻认领的任务重新入队
 */
export async function requeueStaleSubscriptionCancelJobs(staleBefore: Date): Promise<void> {
  await db
    .update(subscriptionCancelJobs)
    .set({ status: "pending", nextAttemptAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(subscriptionCancelJobs.status, "processing"),
        lt(subscriptionCancelJobs.updatedAt, staleBefore),
      ),
    );
}

/**
 * 取消用户所有 active/past_due 订阅并写入 PSP 取消 outbox。
 *
 * 调用方传入事务句柄时，订阅状态与 outbox 同事务提交。
 *
 * @param userId - `users.id`
 * @param client - 可选事务句柄
 */
export async function cancelActiveSubscriptions(userId: string, client?: DbClient): Promise<void> {
  const runner = resolveClient(client);
  const active = (
    await runner
      .select({
        id: subscriptions.id,
        provider: subscriptions.provider,
        providerSubscriptionId: subscriptions.providerSubscriptionId,
      })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.userId, userId),
          inArray(subscriptions.status, ["active", "past_due"]),
        ),
      )
      .limit(20)
  ).filter(
    (row): row is { id: string; provider: string; providerSubscriptionId: string } =>
      typeof row.provider === "string" && typeof row.providerSubscriptionId === "string",
  );
  if (active.length === 0) return;
  await runner
    .update(subscriptions)
    .set({ status: "canceled", cancelAtPeriodEnd: true, updatedAt: new Date() })
    .where(
      and(eq(subscriptions.userId, userId), inArray(subscriptions.status, ["active", "past_due"])),
    );
  for (const subscription of active) {
    await enqueueSubscriptionCancel(
      {
        subscriptionId: subscription.id,
        provider: subscription.provider,
        providerSubscriptionId: subscription.providerSubscriptionId,
      },
      client,
    );
  }
}
