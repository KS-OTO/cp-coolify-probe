/**
 * 删除聚合桶任务 DAL（`stats_purge_jobs`，API-74）。
 *
 * @remarks 语义（`api_req/04_统计与隐私.md:549-660`）：
 * - 幂等键 `ownerKey+scope+deviceId+day`（`ownerKey` 为 `acct:<id>` 或匿名设备的 `dev:<id>`），
 *   窗口 24 h；重复调用返回同一 `purgeJobId` 与同一 `effectiveAt`，并把 `alreadyPurged` 置 `true`；
 * - 删除**同步执行**（30 天 × 288 桶/设备量级），但 `effectiveAt` 保留可见性窗口：
 *   窗口内的查询与上传按契约回 409 `EC-78` + `purgeEta`，窗口后自然为空；
 * - `day` 为 `null` 表示删除全部保留期；`deviceId` 为 `null` 表示账号级（`scope=account`）。
 */
import "server-only";
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { statsPurgeJobs, type StatsPurgeJobRow } from "@/db/schema/stats-purge";
import { prefixedId } from "@/lib/contract/id";

export type { StatsPurgeJobRow };

/** `coalesce(device_id, '')` 表达式（与服务端唯一索引同形） */
const coalesceDevice = sql<string>`coalesce(${statsPurgeJobs.deviceId}, '')`;
/** `coalesce(day, '')` 表达式 */
const coalesceDay = sql<string>`coalesce(${statsPurgeJobs.day}, '')`;

/** 删除范围 */
export type PurgeScope = "device" | "account";

/**
 * 幂等归属键。
 *
 * @param accountId - 账号标识（匿名设备为 null）
 * @param deviceId - 设备标识（账号级为 null）
 * @returns 幂等键前缀
 */
export function purgeOwnerKey(accountId: string | null, deviceId: string | null): string {
  if (accountId !== null) return `acct:${accountId}`;
  return `dev:${deviceId ?? "unknown"}`;
}

/** 建任务入参 */
export interface CreatePurgeJobInput {
  /** 幂等归属键 */
  ownerKey: string;
  /** 归属账号（匿名设备为 null） */
  accountId: string | null;
  /** 删除范围 */
  scope: PurgeScope;
  /** 目标设备（账号级为 null） */
  deviceId: string | null;
  /** 客户端日（null 表示全部保留期） */
  day: string | null;
  /** 解释 `day` 的时区偏移（分钟） */
  tzOffsetMinutes: number | null;
  /** 已删除行数 */
  deletedBuckets: number;
  /** 生效时刻 */
  effectiveAt: Date;
  /** 当前时刻 */
  now: Date;
  /** 事务客户端（可选） */
  client?: DbClient;
}

/** 幂等键入参 */
export interface PurgeKeyInput {
  /** 幂等归属键 */
  ownerKey: string;
  /** 删除范围 */
  scope: PurgeScope;
  /** 目标设备 */
  deviceId: string | null;
  /** 客户端日 */
  day: string | null;
}

/**
 * 按幂等键读取任务。
 *
 * @param input - 幂等键
 * @param client - 事务客户端（可选）
 * @returns 任务；不存在返回 null
 */
export async function findPurgeJob(
  input: PurgeKeyInput,
  client?: DbClient,
): Promise<StatsPurgeJobRow | null> {
  const db = resolveClient(client);
  const [row] = await db
    .select()
    .from(statsPurgeJobs)
    .where(
      and(
        eq(statsPurgeJobs.ownerKey, input.ownerKey),
        eq(statsPurgeJobs.scope, input.scope),
        eq(coalesceDevice, input.deviceId ?? ""),
        eq(coalesceDay, input.day ?? ""),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * 新建任务（幂等键冲突由唯一索引兜底）。
 *
 * @param input - 建任务入参
 * @returns 落库后的任务行
 */
export async function createPurgeJob(input: CreatePurgeJobInput): Promise<StatsPurgeJobRow> {
  const db = resolveClient(input.client);
  const [row] = await db
    .insert(statsPurgeJobs)
    .values({
      purgeJobId: prefixedId("purge"),
      ownerKey: input.ownerKey,
      accountId: input.accountId,
      scope: input.scope,
      deviceId: input.deviceId,
      day: input.day,
      tzOffsetMinutes: input.tzOffsetMinutes,
      status: "completed",
      deletedBuckets: input.deletedBuckets,
      effectiveAt: input.effectiveAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .returning();
  if (row === undefined) throw new Error("stats_purge_jobs insert returned no row");
  return row;
}

/** 进行中任务查询入参 */
export interface ActivePurgeInput {
  /** 归属账号（匿名设备为 null） */
  accountId: string | null;
  /** 调用方幂等归属键 */
  ownerKey: string;
  /** 目标设备集合（`null` 表示只看账号级任务） */
  deviceIds: readonly string[] | null;
  /** 当前时刻 */
  now: Date;
}

/**
 * 查询覆盖本次读写的进行中任务（可见性窗口内）。
 *
 * @param input - 查询入参
 * @param client - 事务客户端（可选）
 * @returns 命中的任务；无则 null
 */
export async function findActivePurge(
  input: ActivePurgeInput,
  client?: DbClient,
): Promise<StatsPurgeJobRow | null> {
  const db = resolveClient(client);
  const scopeFilter =
    input.deviceIds === null
      ? eq(statsPurgeJobs.scope, "account")
      : inArray(statsPurgeJobs.deviceId, ["", ...input.deviceIds]);
  const ownerFilter =
    input.accountId === null
      ? eq(statsPurgeJobs.ownerKey, input.ownerKey)
      : or(
          eq(statsPurgeJobs.accountId, input.accountId),
          eq(statsPurgeJobs.ownerKey, input.ownerKey),
        );
  const [row] = await db
    .select()
    .from(statsPurgeJobs)
    .where(
      and(
        ownerFilter,
        gt(statsPurgeJobs.effectiveAt, input.now),
        sql`(${statsPurgeJobs.scope} = 'account' OR ${scopeFilter})`,
      ),
    )
    .limit(1);
  return row ?? null;
}
