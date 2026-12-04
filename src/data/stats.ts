/**
 * 聚合统计 DAL（`stats_periods`，P3-01 / APP API-72）。
 *
 * 纪律：
 * - **单写入口**：`upsertStatsPeriod` 是唯一的周期写入点，同键覆盖写、不累加；
 * - **归属快照**：`account_id` 取上传时的令牌归属，不参与幂等判定；
 * - **只存聚合体**：域名/IP 以 JSONB 存储，禁止字段在契约层已被拒（不在本层兜底）。
 */
import "server-only";
import { and, eq, gt, inArray, lt } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { statsPeriods } from "@/db/schema/stats";
import type { AggregatePayload } from "@/lib/contract/stats-aggregate";
import type { Dimensions, DomainCount } from "@/lib/contract/stats-shape";

/** 周期写入入参 */
export interface UpsertStatsPeriodInput {
  /** 上传设备（令牌 `deviceId`） */
  deviceId: string;
  /** 上传时的账号归属（匿名设备为 null） */
  accountId: string | null;
  /** 已通过契约校验的载荷 */
  payload: AggregatePayload;
  /** 请求体字节数 */
  bytes: number;
  /** 服务端当前时刻 */
  now: Date;
  /** 事务客户端（幂等场景与幂等行同提交） */
  client?: DbClient;
}

/** 周期写入结果 */
export interface UpsertStatsPeriodResult {
  /** 是否覆盖既有周期（同键二次上传 → `duplicates=1`） */
  duplicate: boolean;
}

/**
 * 覆盖写入一个聚合周期。
 *
 * @param input - 写入入参
 * @returns 是否覆盖既有行
 */
export async function upsertStatsPeriod(
  input: UpsertStatsPeriodInput,
): Promise<UpsertStatsPeriodResult> {
  const db = resolveClient(input.client);
  const { payload, now } = input;

  const [existing] = await db
    .select({ deviceId: statsPeriods.deviceId })
    .from(statsPeriods)
    .where(
      and(
        eq(statsPeriods.deviceId, input.deviceId),
        eq(statsPeriods.periodStart, payload.periodStart),
      ),
    )
    .for("update");

  const values = {
    deviceId: input.deviceId,
    periodStart: payload.periodStart,
    accountId: input.accountId,
    periodEnd: payload.periodEnd,
    bucketMinutes: payload.bucketMinutes,
    tzOffsetMinutes: payload.tzOffsetMinutes,
    totalQueries: payload.totalQueries,
    p50Hist: payload.p50Hist,
    dimensions: payload.dimensions,
    protocolShare: payload.protocolShare,
    topDomains: payload.topDomains,
    topIps: payload.topIps,
    truncatedDomains: payload.truncatedDomains,
    truncatedIps: payload.truncatedIps,
    payloadBytes: input.bytes,
    kAnonymity: payload.k,
    updatedAt: now,
  };

  if (existing === undefined) {
    await db.insert(statsPeriods).values({ ...values, createdAt: now });
    return { duplicate: false };
  }

  await db
    .update(statsPeriods)
    .set(values)
    .where(
      and(
        eq(statsPeriods.deviceId, input.deviceId),
        eq(statsPeriods.periodStart, payload.periodStart),
      ),
    );
  return { duplicate: true };
}

/** 周期读模型（查询与删除链的单位） */
export interface StatsPeriodRecord {
  /** 设备标识 */
  deviceId: string;
  /** 周期起点 */
  periodStart: Date;
  /** 周期终点 */
  periodEnd: Date;
  /** 周期查询总数 */
  totalQueries: number;
}

/**
 * 读取单周期（幂等回放与删除链对账用）。
 *
 * @param deviceId - 设备标识
 * @param periodStart - 周期起点
 * @param client - 事务客户端（可选）
 * @returns 周期；不存在返回 null
 */
export async function readStatsPeriod(
  deviceId: string,
  periodStart: Date,
  client?: DbClient,
): Promise<StatsPeriodRecord | null> {
  const db = resolveClient(client);
  const [row] = await db
    .select({
      deviceId: statsPeriods.deviceId,
      periodStart: statsPeriods.periodStart,
      periodEnd: statsPeriods.periodEnd,
      totalQueries: statsPeriods.totalQueries,
    })
    .from(statsPeriods)
    .where(and(eq(statsPeriods.deviceId, deviceId), eq(statsPeriods.periodStart, periodStart)))
    .limit(1);
  return row ?? null;
}

/** 查询侧行投影（API-73 聚合输入） */
export interface StatsPeriodRow {
  /** 周期起点 */
  periodStart: Date;
  /** 周期查询总数 */
  totalQueries: number;
  /** 上行 24 槽 */
  p50Hist: number[];
  /** 五段维度 */
  dimensions: Dimensions;
  /** 协议占比 */
  protocolShare: { system: number; encrypted: number };
  /** Top 域名 */
  topDomains: DomainCount[];
}

/** 区间读入参 */
export interface StatsRangeInput {
  /** 目标设备集合（空集合直接返回空） */
  deviceIds: readonly string[];
  /** 区间起点（含） */
  from: Date;
  /** 区间终点（不含） */
  to: Date;
  /** 事务客户端（可选） */
  client?: DbClient;
}

/**
 * 读取区间内的周期行（`period_end > from AND period_start < to`）。
 *
 * @param input - 区间入参
 * @returns 行集合；设备集合为空时返回空数组
 */
export async function listStatsPeriods(input: StatsRangeInput): Promise<StatsPeriodRow[]> {
  if (input.deviceIds.length === 0) return [];
  const db = resolveClient(input.client);
  return db
    .select({
      periodStart: statsPeriods.periodStart,
      totalQueries: statsPeriods.totalQueries,
      p50Hist: statsPeriods.p50Hist,
      dimensions: statsPeriods.dimensions,
      protocolShare: statsPeriods.protocolShare,
      topDomains: statsPeriods.topDomains,
    })
    .from(statsPeriods)
    .where(
      and(
        inArray(statsPeriods.deviceId, [...input.deviceIds]),
        lt(statsPeriods.periodStart, input.to),
        gt(statsPeriods.periodEnd, input.from),
      ),
    );
}

/**
 * 删除区间内的周期行（API-74 删除链）。
 *
 * @param input - 区间入参
 * @returns 实际删除行数
 */
export async function deleteStatsPeriods(input: StatsRangeInput): Promise<number> {
  if (input.deviceIds.length === 0) return 0;
  const db = resolveClient(input.client);
  const removed = await db
    .delete(statsPeriods)
    .where(
      and(
        inArray(statsPeriods.deviceId, [...input.deviceIds]),
        lt(statsPeriods.periodStart, input.to),
        gt(statsPeriods.periodEnd, input.from),
      ),
    )
    .returning({ periodStart: statsPeriods.periodStart });
  return removed.length;
}
