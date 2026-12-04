/**
 * OAuth 登录尝试记录 DAL（v2.2.5 契约 §3.2）。
 *
 * - insert：mapProfileToUser 每次回调插入（含原始外部角色数组）
 * - findPending：已绑定用户按 (provider, account) 查最近未消费记录（10 分钟 TTL）
 * - consume：原子消费（WHERE consumed_at IS NULL → 置位；并发仅一次成功）
 *
 * @remarks
 * - 仅限服务端调用（import "server-only"）
 * - 拒绝登录也消费（防重复判定）；TTL 记录由查询过滤，并由插入点机会式节流
 *   清理（A-86 收口：未消费超 10 分钟 + 已消费超 7 天两类都删，表不再增长）
 */
import "server-only";
import { and, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";

import { db } from "@/db";
import { oauthLoginAttempts, type NewOAuthLoginAttempt } from "@/db/schema/oauth-login-attempts";

/** 待消费记录新鲜度窗口（10 分钟） */
const ATTEMPT_TTL_MS = 10 * 60 * 1000;

/** 已消费记录保留窗口（7 天；判定上下文排查用，到期即删——A-86 表无清理收口） */
const CONSUMED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** 机会式清理节流（进程级；10 分钟最多跑一次 DELETE，回调热路径零额外写放大） */
let lastPurgeAt = 0;
const PURGE_INTERVAL_MS = 10 * 60 * 1000;

/** 待消费尝试（含原始角色数组） */
export interface PendingAttempt {
  id: string;
  providerId: string;
  accountId: string;
  roles: string[];
}

/**
 * 插入登录尝试记录。
 *
 * A-86：插入点顺带触发**节流清理**（每进程 ≥10 分钟一次；fire-and-forget，
 * 失败静默）——仓库无独立定时任务宿主，机会式自清理保证表不无限增长。
 */
export async function insertOAuthLoginAttempt(
  input: Pick<NewOAuthLoginAttempt, "providerId" | "accountId" | "roles">,
): Promise<void> {
  const id = (await import("nanoid")).nanoid(21);
  await db.insert(oauthLoginAttempts).values({ id, ...input, createdAt: new Date() });
  const now = Date.now();
  if (now - lastPurgeAt >= PURGE_INTERVAL_MS) {
    lastPurgeAt = now;
    void purgeInBackground();
  }
}

/** 机会式清理（fire-and-forget；失败不影响判定通道，下次插入重试） */
async function purgeInBackground(): Promise<void> {
  try {
    await purgeExpiredAttempts();
  } catch {
    // 清理失败静默——TTL 语义由查询过滤兜底
  }
}

/**
 * 查最近未消费的登录尝试（10 分钟内）。
 *
 * @param providerId - OAuth 源
 * @param accountId - 第三方账号 sub
 * @returns 待消费尝试或 null
 */
export async function findPendingAttempt(
  providerId: string,
  accountId: string,
): Promise<PendingAttempt | null> {
  const freshSince = new Date(Date.now() - ATTEMPT_TTL_MS);
  const [row] = await db
    .select({
      id: oauthLoginAttempts.id,
      providerId: oauthLoginAttempts.providerId,
      accountId: oauthLoginAttempts.accountId,
      roles: oauthLoginAttempts.roles,
    })
    .from(oauthLoginAttempts)
    .where(
      and(
        eq(oauthLoginAttempts.providerId, providerId),
        eq(oauthLoginAttempts.accountId, accountId),
        isNull(oauthLoginAttempts.consumedAt),
        sql`${oauthLoginAttempts.createdAt} > ${freshSince.toISOString()}`,
      ),
    )
    .orderBy(desc(oauthLoginAttempts.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * 原子消费登录尝试（置 consumed_at；仅未消费记录可消费）。
 *
 * @param id - 尝试记录 ID
 * @returns true=本次调用成功消费（并发下仅一次）
 */
export async function consumeOAuthLoginAttempt(id: string): Promise<boolean> {
  const [row] = await db
    .update(oauthLoginAttempts)
    .set({ consumedAt: new Date() })
    .where(and(eq(oauthLoginAttempts.id, id), isNull(oauthLoginAttempts.consumedAt)))
    .returning({ id: oauthLoginAttempts.id });
  return row !== undefined;
}

/**
 * 清理过期记录（A-86 表无清理收口）：
 * - 未消费且超过新鲜窗口（10 分钟）——已不可能被判定消费；
 * - 已消费但超过保留窗口（7 天）——判定上下文排查价值到期即删。
 * 由 `insertOAuthLoginAttempt` 机会式节流触发（亦可被外部定时任务调用）。
 *
 * @returns 删除行数
 */
export async function purgeExpiredAttempts(): Promise<number> {
  const freshCutoff = new Date(Date.now() - ATTEMPT_TTL_MS);
  const consumedCutoff = new Date(Date.now() - CONSUMED_RETENTION_MS);
  const rows = await db
    .delete(oauthLoginAttempts)
    .where(
      or(
        and(isNull(oauthLoginAttempts.consumedAt), lt(oauthLoginAttempts.createdAt, freshCutoff)),
        and(
          isNotNull(oauthLoginAttempts.consumedAt),
          lt(oauthLoginAttempts.createdAt, consumedCutoff),
        ),
      ),
    )
    .returning({ id: oauthLoginAttempts.id });
  return rows.length;
}
