/**
 * 幂等键 DAL（C-12）：同键同体返回首次响应，同键异体 409 `EC-98`。
 *
 * 并发口径：事务内先取 advisory lock（分区表无法再建 `(scope, endpoint, key)` 唯一索引），
 * 再 `select … for update`；无行即插入占位并执行 `run`，有行则复用缓存（`replayed`）。
 * 10 个并发同键调用里只有一个真正执行（「只释放一次额度」）。
 *
 * @remarks 只缓存成功响应；`run` 抛错时事务回滚，键行一并撤销（端侧可重试）。
 */
import "server-only";
import { and, eq, sql } from "drizzle-orm";

import type { DbClient } from "@/data/client";
import { db } from "@/db";
import { rowOf } from "@/db/rows";
import { idempotencyKeys } from "@/db/schema/idempotency";
import { prefixedId } from "@/lib/contract/id";

/** 幂等窗口（24h；APP `02_设备与邀请.md:256`） */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** 幂等域错误码（procedure 层映射为 409 `EC-98`） */
export type IdempotencyDomainCode = "IDEMPOTENCY_CONFLICT";

/** 幂等域业务错误：同一键携带了不同请求体 */
export class IdempotencyDomainError extends Error {
  /** 错误码 */
  readonly code: IdempotencyDomainCode;

  /**
   * @param code - 域错误码
   * @param message - 已模糊化的对外消息
   */
  constructor(code: IdempotencyDomainCode, message: string) {
    super(message);
    this.name = "IdempotencyDomainError";
    this.code = code;
  }
}

/**
 * 幂等执行入参。
 */
export interface IdempotentRunInput<T> {
  /** 调用者主体（`accountId` 或 `deviceId`） */
  scope: string;
  /** 端点标识（`METHOD path` 模板） */
  endpoint: string;
  /** 端侧幂等键（小写 UUIDv7） */
  key: string;
  /** 请求体指纹（sha256 hex） */
  requestHash: string;
  /** 首次执行体；在事务内调用，可写库 */
  run: (client: DbClient) => Promise<{ code: string; body: T }>;
  /** 当前时刻（测试注入） */
  now?: Date;
  /** 幂等窗口（默认 24h） */
  ttlMs?: number;
}

/**
 * 幂等执行结果。
 */
export interface IdempotentRunResult<T> {
  /** 业务码（`OK` 等） */
  code: string;
  /** 响应体（首次或缓存） */
  body: T;
  /** 是否为重放（端侧据此置 `replayed`，不二次签发令牌/不二次释放额度） */
  replayed: boolean;
}

/**
 * 首次执行：插入占位行 → 跑业务体 → 回写缓存响应。
 *
 * @param tx - 当前事务
 * @param input - 幂等入参
 * @param at - 当前时刻
 * @param expiresAt - 窗口到期时刻
 * @returns 首次结果（`replayed=false`）
 */
async function runFresh<T>(
  tx: DbClient,
  input: IdempotentRunInput<T>,
  at: Date,
  expiresAt: Date,
): Promise<IdempotentRunResult<T>> {
  const [created] = await tx
    .insert(idempotencyKeys)
    .values({
      id: prefixedId("idempotency"),
      scope: input.scope,
      endpoint: input.endpoint,
      key: input.key,
      requestHash: input.requestHash,
      createdAt: at,
      expiresAt,
    })
    .returning({ id: idempotencyKeys.id });
  if (created === undefined) {
    throw new IdempotencyDomainError("IDEMPOTENCY_CONFLICT", "幂等键状态异常");
  }

  const fresh = await input.run(tx);
  await tx
    .update(idempotencyKeys)
    .set({ responseCode: fresh.code, responseBody: fresh.body })
    .where(eq(idempotencyKeys.id, created.id));
  return { code: fresh.code, body: fresh.body, replayed: false };
}

/**
 * 已有行：同键异体即冲突；已缓存则重放；过期则原行重置后重跑。
 *
 * @param tx - 当前事务
 * @param input - 幂等入参
 * @param row - 已加锁的既有行
 * @param at - 当前时刻
 * @param expiresAt - 窗口到期时刻
 * @returns 重放结果或重跑结果
 */
async function reuseRow<T>(
  tx: DbClient,
  input: IdempotentRunInput<T>,
  row: typeof idempotencyKeys.$inferSelect,
  at: Date,
  expiresAt: Date,
): Promise<IdempotentRunResult<T>> {
  const expired = row.expiresAt.getTime() <= at.getTime();
  if (!expired && row.requestHash !== input.requestHash) {
    throw new IdempotencyDomainError("IDEMPOTENCY_CONFLICT", "同一幂等键携带了不同请求");
  }
  if (!expired && row.responseBody !== null) {
    return { code: row.responseCode ?? "OK", body: rowOf<T>(row.responseBody), replayed: true };
  }

  if (expired) {
    await tx
      .update(idempotencyKeys)
      .set({
        requestHash: input.requestHash,
        responseCode: null,
        responseBody: null,
        createdAt: at,
        expiresAt,
      })
      .where(eq(idempotencyKeys.id, row.id));
  }

  const result = await input.run(tx);
  await tx
    .update(idempotencyKeys)
    .set({ responseCode: result.code, responseBody: result.body })
    .where(eq(idempotencyKeys.id, row.id));
  return { code: result.code, body: result.body, replayed: false };
}

/**
 * 幂等执行：取事务级锁 → `select … for update` → 首次执行或复用缓存。
 *
 * @param input - 作用域、端点、键、指纹与执行体
 * @returns 响应体与是否重放
 * @throws {@link IdempotencyDomainError} 同键异体
 */
export async function runIdempotent<T>(
  input: IdempotentRunInput<T>,
): Promise<IdempotentRunResult<T>> {
  const at = input.now ?? new Date();
  const expiresAt = new Date(at.getTime() + (input.ttlMs ?? IDEMPOTENCY_TTL_MS));
  const lockKey = `${input.scope}|${input.endpoint}|${input.key}`;

  return db.transaction(async (tx) => {
    // 分区表上的唯一索引必须包含分区键，`(scope, endpoint, key)` 无法再做唯一约束；
    // 跨分区去重改由事务级 advisory lock 串行化（同键并发里只有一个真正执行）。
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey})::bigint)`);

    const [row] = await tx
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.scope, input.scope),
          eq(idempotencyKeys.endpoint, input.endpoint),
          eq(idempotencyKeys.key, input.key),
        ),
      )
      .for("update");

    return row === undefined
      ? runFresh(tx, input, at, expiresAt)
      : reuseRow(tx, input, row, at, expiresAt);
  });
}
