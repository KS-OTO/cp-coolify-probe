/**
 * 删除聚合桶处理器（P3-02：API-74 `DELETE /api/v1/stats/aggregate`）。
 *
 * 依据：APP `04_统计与隐私.md` §5（含 `V-74-01~V-74-11`）。
 *
 * 纪律：
 * - 同步删除 + 可见性窗口：`effectiveAt` 前的查询与上传回 409 `EC-78`；
 * - 幂等键 `ownerKey+scope+deviceId+day`（24 h）命中返回同 `purgeJobId`/`effectiveAt`；
 * - `day` 按 `tzOffsetMinutes` 解释客户端日，缺省按 UTC；晚于当前客户端日 422 `EC-55`；
 * - 早于保留窗口（30 天）回 200 `alreadyPurged=true`，不做删除；
 * - 账号级删除仅主控（设备令牌一律 403 `EC-29`）；
 * - 不删本机原始日志、不改同意状态、不删账号或设备。
 */
import { ORPCError, implement } from "@orpc/server";

import { listAccountDeviceIds, readDevice } from "@/data/devices";
import { deleteStatsPeriods } from "@/data/stats";
import {
  createPurgeJob,
  findPurgeJob,
  purgeOwnerKey,
  type StatsPurgeJobRow,
} from "@/data/stats-purge";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { createSlidingWindowLimiter } from "@/lib/contract/rate-limit";
import { STATS_RETENTION_DAYS } from "@/lib/contract/stats-policy";
import type { Context } from "@/server/context";

import { deviceOrAccountAuthMiddleware } from "../devices/middleware";
import { STATS_ERROR_CODES } from "./contracts";
import { guardStatsRate, statsParamInvalid } from "./procedure-errors";
import { callerAccountId, unauthorized, type StatsCaller } from "./query-auth";
import { statsQueryContract } from "./query-contracts";

/** 删除频控（3 次/分钟/主体） */
const PURGE_LIMIT_MAX = 3;
/** 频控窗口 */
const WINDOW_MS = 60_000;
/** 幂等窗口（24 h） */
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
/** 可见性窗口（删除后仍拒绝读写 15 分钟） */
const VISIBILITY_MS = 15 * 60 * 1000;
/** 一天毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;
/** 时区下限（分钟） */
const MIN_TZ = -720;
/** 时区上限（分钟） */
const MAX_TZ = 840;

/** 删除频控桶 */
const PURGE_LIMIT = createSlidingWindowLimiter({ limit: PURGE_LIMIT_MAX, windowMs: WINDOW_MS });

/** 清空频控桶（仅测试） */
export function resetPurgeRateLimits(): void {
  PURGE_LIMIT.reset();
}

const impl = implement(statsQueryContract).$context<Context>().use(deviceOrAccountAuthMiddleware);

/** 删除请求 */
export interface PurgeRequest {
  /** `device` / `account` */
  scope: "device" | "account";
  /** 目标设备（可缺省） */
  deviceId?: string | undefined;
  /** 客户端日 `YYYY-MM-DD`（可缺省） */
  day?: string | undefined;
  /** 解释 `day` 的时区（分钟，可缺省） */
  tzOffsetMinutes?: number | undefined;
}

/** 删除目标 */
interface PurgeTargets {
  /** 账号（匿名设备为 null） */
  accountId: string | null;
  /** 目标设备集合 */
  deviceIds: string[];
  /** 目标设备（账号级为 null） */
  deviceId: string | null;
}

/** 已校验的删除计划 */
interface PurgePlan {
  /** 目标 */
  targets: PurgeTargets;
  /** 幂等归属键 */
  ownerKey: string;
  /** 客户端日 */
  day: string | null;
  /** 时区（分钟） */
  tzOffsetMinutes: number;
  /** 删除区间 */
  range: { from: Date; to: Date };
  /** 早于保留窗口（不删除） */
  expired: boolean;
}

/**
 * 频控判定（超限抛 429）。
 *
 * @param ownerKey - 桶键
 * @param resHeaders - 响应头（写 `Retry-After`）
 */
function guardRate(ownerKey: string, resHeaders: Headers | undefined): void {
  guardStatsRate(PURGE_LIMIT, ownerKey, resHeaders, "STATS_PURGE_RATE_LIMITED");
}

/**
 * 403 `EC-29`（越权或不存在）。
 *
 * @returns oRPC 错误
 */
function forbiddenPurge(): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.forbidden, { message: "无权限或设备不存在", data: {} });
}

/**
 * 计算客户端日区间。
 *
 * @param day - `YYYY-MM-DD`
 * @param tzOffsetMinutes - 时区偏移（分钟）
 * @returns 起止（含头不含尾）
 */
export function dayBounds(day: string, tzOffsetMinutes: number): { from: Date; to: Date } {
  const [year, month, date] = day.split("-").map(Number);
  const midnight = Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1);
  const from = new Date(midnight - tzOffsetMinutes * 60 * 1000);
  return { from, to: new Date(from.getTime() + DAY_MS) };
}

/**
 * 客户端日字符串。
 *
 * @param at - 时刻
 * @param tzOffsetMinutes - 时区偏移（分钟）
 * @returns `YYYY-MM-DD`
 */
export function clientDayOf(at: Date, tzOffsetMinutes: number): string {
  return new Date(at.getTime() + tzOffsetMinutes * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 唯一约束冲突判定（PG 23505，含 `cause` 链）。
 *
 * @param error - 捕获的错误
 * @returns 是否唯一冲突
 */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && (error as { code?: unknown }).code === "23505") return true;
  if ("cause" in error) return isUniqueViolation((error as { cause?: unknown }).cause);
  return false;
}

/**
 * 账号级删除目标（仅主控）。
 *
 * @param caller - 调用方
 * @param accountId - 调用方账号
 * @returns 目标
 */
async function accountTargets(caller: StatsCaller, accountId: string): Promise<PurgeTargets> {
  if (caller.app === null) throw forbiddenPurge();
  if (caller.app.deviceId !== null) {
    const master = await readDevice(caller.app.deviceId);
    if (master?.role !== "master" || master.status !== "active") {
      throw forbiddenPurge();
    }
  }
  return { accountId, deviceIds: await listAccountDeviceIds(accountId), deviceId: null };
}

/**
 * 调用方自身设备标识。
 *
 * @param caller - 调用方
 * @returns 设备标识（匿名设备为 null）
 */
function ownDeviceId(caller: StatsCaller): string | null {
  return caller.device?.deviceId ?? caller.app?.deviceId ?? null;
}

/**
 * 目标设备归属校验。
 *
 * @param target - 目标设备
 * @param accountId - 调用方账号（匿名设备为 null）
 */
async function assertTargetOwned(target: string, accountId: string | null): Promise<void> {
  if (accountId === null) return;
  const device = await readDevice(target);
  if (device === null || device.accountId !== accountId || device.status === "removed") {
    throw forbiddenPurge();
  }
}

/**
 * 设备级删除目标。
 *
 * @param caller - 调用方
 * @param accountId - 调用方账号（匿名设备为 null）
 * @param requested - 请求指定的设备
 * @returns 目标
 */
async function deviceTargets(
  caller: StatsCaller,
  accountId: string | null,
  requested: string | undefined,
): Promise<PurgeTargets> {
  const own = ownDeviceId(caller);
  const target = requested ?? own;
  if (target === null) throw statsParamInvalid("deviceId", "required");
  if (own !== null && target !== own && accountId === null) throw forbiddenPurge();
  await assertTargetOwned(target, accountId);
  return { accountId, deviceIds: [target], deviceId: target };
}

/**
 * 解析删除目标集合。
 *
 * @param caller - 调用方
 * @param request - 删除请求
 * @returns 目标（含账号）
 */
async function resolveTargets(caller: StatsCaller, request: PurgeRequest): Promise<PurgeTargets> {
  const accountId = await callerAccountId(caller);
  if (request.scope === "account") {
    if (accountId === null) throw forbiddenPurge();
    return accountTargets(caller, accountId);
  }
  return deviceTargets(caller, accountId, request.deviceId);
}

/**
 * 校验时区偏移。
 *
 * @param tzOffsetMinutes - 请求值
 * @returns 合法偏移
 */
function resolveTz(tzOffsetMinutes: number | undefined): number {
  const tz = tzOffsetMinutes ?? 0;
  if (tz < MIN_TZ || tz > MAX_TZ) throw statsParamInvalid("tzOffsetMinutes", "out_of_range");
  if (tz % 15 !== 0) throw statsParamInvalid("tzOffsetMinutes", "not_multiple_of_15");
  return tz;
}

/**
 * 组装删除计划。
 *
 * @param caller - 调用方
 * @param request - 删除请求
 * @param now - 当前时间
 * @returns 计划
 */
async function buildPlan(
  caller: StatsCaller,
  request: PurgeRequest,
  now: Date,
): Promise<PurgePlan> {
  const tzOffsetMinutes = resolveTz(request.tzOffsetMinutes);
  const targets = await resolveTargets(caller, request);
  const day = request.day ?? null;
  if (day !== null && day > clientDayOf(now, tzOffsetMinutes)) {
    throw statsParamInvalid("day", "future_day");
  }
  const range =
    day === null
      ? { from: new Date(now.getTime() - STATS_RETENTION_DAYS * DAY_MS), to: now }
      : dayBounds(day, tzOffsetMinutes);
  const expired =
    day !== null && range.to.getTime() < now.getTime() - STATS_RETENTION_DAYS * DAY_MS;
  return {
    targets,
    ownerKey: purgeOwnerKey(targets.accountId, targets.deviceId),
    day,
    tzOffsetMinutes,
    range,
    expired,
  };
}

/**
 * 幂等回放。
 *
 * @param plan - 删除计划
 * @param now - 当前时间
 * @returns 已有任务的响应；无则 null
 */
async function replayExisting(plan: PurgePlan, now: Date): Promise<PurgeResponse | null> {
  const existing = await findPurgeJob({
    ownerKey: plan.ownerKey,
    scope: plan.targets.deviceId === null ? "account" : "device",
    deviceId: plan.targets.deviceId,
    day: plan.day,
  });
  if (existing === null) return null;
  if (now.getTime() - existing.createdAt.getTime() >= IDEMPOTENCY_TTL_MS) return null;
  return toResponse(existing, true);
}

/** 删除响应 */
export interface PurgeResponse {
  /** 删除行数 */
  deletedBuckets: number;
  /** 任务标识 */
  purgeJobId: string;
  /** 生效时刻 */
  effectiveAt: string;
  /** 是否幂等回放 */
  alreadyPurged: boolean;
}

/**
 * 任务行 → 响应。
 *
 * @param job - 任务行
 * @param alreadyPurged - 是否回放
 * @returns 响应
 */
function toResponse(job: StatsPurgeJobRow, alreadyPurged: boolean): PurgeResponse {
  return {
    deletedBuckets: job.deletedBuckets,
    purgeJobId: job.purgeJobId,
    effectiveAt: job.effectiveAt.toISOString(),
    alreadyPurged,
  };
}

/**
 * 落库任务（唯一冲突时回读）。
 *
 * @param plan - 删除计划
 * @param deletedBuckets - 删除行数
 * @param now - 当前时间
 * @returns 响应
 */
async function persistJob(
  plan: PurgePlan,
  deletedBuckets: number,
  now: Date,
): Promise<PurgeResponse> {
  const effectiveAt = plan.expired ? now : new Date(now.getTime() + VISIBILITY_MS);
  const key = {
    ownerKey: plan.ownerKey,
    scope: plan.targets.deviceId === null ? ("account" as const) : ("device" as const),
    deviceId: plan.targets.deviceId,
    day: plan.day,
  };
  try {
    const job = await createPurgeJob({
      ownerKey: plan.ownerKey,
      accountId: plan.targets.accountId,
      scope: key.scope,
      deviceId: plan.targets.deviceId,
      day: plan.day,
      tzOffsetMinutes: plan.day === null ? null : plan.tzOffsetMinutes,
      deletedBuckets,
      effectiveAt,
      now,
    });
    return toResponse(job, plan.expired);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await findPurgeJob(key);
    if (raced === null) throw error;
    return toResponse(raced, true);
  }
}

/** 删除桶处理器 */
export const statsPurgeProcedures = {
  purgeAggregate: impl.purgeAggregate.handler(async ({ input, context }) => {
    const caller: StatsCaller = { app: context.app, device: context.device };
    const now = new Date();
    const plan = await buildPlan(caller, input, now);
    if (plan.targets.accountId === null && caller.device === null) {
      throw unauthorized("缺少有效凭证");
    }
    guardRate(plan.ownerKey, context.resHeaders);

    const replay = await replayExisting(plan, now);
    if (replay !== null) return replay;

    const deletedBuckets = plan.expired
      ? 0
      : await deleteStatsPeriods({
          deviceIds: plan.targets.deviceIds,
          from: plan.range.from,
          to: plan.range.to,
        });

    const response = await persistJob(plan, deletedBuckets, now);
    await writeOperationAudit({
      action: "stats.aggregate-purge",
      resource: "stats_period",
      targetId: `${plan.ownerKey}@${plan.day ?? "all"}`,
      summary: `删除聚合桶 ${deletedBuckets} 行`,
      actorRole: plan.targets.accountId === null ? "app-device" : "app-account",
      status: "success",
      metadata: {
        scope: input.scope,
        deletedBuckets,
        day: plan.day,
        effectiveAt: response.effectiveAt,
      },
    });
    return response;
  }),
};
