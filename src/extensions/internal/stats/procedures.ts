/**
 * 统计域处理器（P3-01：API-71 上行边界 / API-72 聚合上传）。
 *
 * 依据：APP `04_统计与隐私.md` §2（含 `uploadLimits` 五项）、§3（含 V-72-01~V-72-25）。
 *
 * 纪律：
 * - 设备通道只认 `dst_` 令牌，`deviceId` 取自令牌，不接受载荷指定；
 * - 聚合写入前必须过同意门禁（状态 + 纪元双判，`EC-67`）；
 * - 载荷校验在 `src/lib/contract/stats-aggregate.ts` 完成，错误码按规则分流；
 * - 幂等键由服务端派生（`deviceId+periodStart+periodEnd`），同键异体 409 `EC-98`；
 * - 审计只记结果与计数，不记域名、IP、维度键值。
 */
import { ORPCError, implement } from "@orpc/server";

import type { DbClient } from "@/data/client";
import { readStatsConsent } from "@/data/consent";
import { IdempotencyDomainError, runIdempotent } from "@/data/idempotency";
import { upsertStatsPeriod } from "@/data/stats";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { createSlidingWindowLimiter, RateLimitExceeded } from "@/lib/contract/rate-limit";
import {
  validateAggregatePayload,
  type AggregatePayload,
  type StatsViolation,
} from "@/lib/contract/stats-aggregate";
import {
  ALLOWED_AGGREGATE_FIELDS,
  BUCKET_MINUTES,
  DEFAULT_RETENTION,
  DOMAIN_K_ANONYMITY,
  FORBIDDEN_FIELDS,
  RETENTION_OPTIONS,
  STATS_CONSENT_VERSION,
  STATS_POLICY_VERSION,
  STATS_RETENTION_DAYS,
  STATS_UPLOAD_LIMITS,
} from "@/lib/contract/stats-policy";
import type { Context } from "@/server/context";

import { deviceAuthMiddleware } from "../devices/middleware";
import { STATS_ERROR_CODES, statsContract, statsErrors } from "./contracts";

/** 上行边界读频控（60 次/分钟/设备） */
const UPLINK_LIMIT_MAX = 60;
/** 聚合上传频控（12 次/分钟/设备） */
const UPLOAD_LIMIT_MAX = 12;
/** 频控窗口 */
const WINDOW_MS = 60_000;
/** 幂等窗口（全册统一 24h，仅 API-79 诊断包 7 天） */
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
/** 幂等作用域端点 */
const UPLOAD_ENDPOINT = "POST /api/v1/stats/aggregate";

/** 上行边界频控桶 */
const UPLINK_LIMIT = createSlidingWindowLimiter({ limit: UPLINK_LIMIT_MAX, windowMs: WINDOW_MS });
/** 聚合上传频控桶 */
const UPLOAD_LIMIT = createSlidingWindowLimiter({ limit: UPLOAD_LIMIT_MAX, windowMs: WINDOW_MS });

/** 清空频控桶（仅测试） */
export function resetStatsRateLimits(): void {
  UPLINK_LIMIT.reset();
  UPLOAD_LIMIT.reset();
}

const impl = implement(statsContract).$context<Context>().use(deviceAuthMiddleware);

/**
 * 频控判定（超限抛 429）。
 *
 * @param limiter - 限流器
 * @param deviceId - 设备标识
 * @param resHeaders - 响应头（写入 `Retry-After`）
 * @param dataCode - 端上分流标记
 */
function takeRateLimit(
  limiter: ReturnType<typeof createSlidingWindowLimiter>,
  deviceId: string,
  resHeaders: Headers | undefined,
  dataCode: string,
): void {
  try {
    limiter.take(deviceId);
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    resHeaders?.set("retry-after", String(error.retryAfter));
    throw new ORPCError(STATS_ERROR_CODES.rateLimited, {
      message: statsErrors[STATS_ERROR_CODES.rateLimited].message,
      data: { code: dataCode, retryAfter: error.retryAfter },
    });
  }
}

/**
 * 同意门禁：状态必须 `granted` 且令牌纪元等于记录纪元。
 *
 * @param deviceId - 设备标识
 * @param tokenEpoch - 令牌内的同意纪元
 */
async function assertConsent(deviceId: string, tokenEpoch: number): Promise<void> {
  const record = await readStatsConsent(deviceId);
  if (record?.state !== "granted") {
    throw new ORPCError(STATS_ERROR_CODES.consentRequired, {
      message: statsErrors[STATS_ERROR_CODES.consentRequired].message,
      data: { consentedDeviceCount: 0, reason: "unconsented" },
    });
  }
  if (record.consentEpoch !== tokenEpoch) {
    throw new ORPCError(STATS_ERROR_CODES.consentRequired, {
      message: statsErrors[STATS_ERROR_CODES.consentRequired].message,
      data: { consentedDeviceCount: 1, reason: "epoch_stale" },
    });
  }
}

/**
 * 违规 → 契约错误。
 *
 * @param violation - 校验违规
 * @returns 待抛出的 oRPC 错误
 */
function violationError(violation: StatsViolation): ORPCError<string, Record<string, unknown>> {
  return new ORPCError(violation.code, {
    message: statsErrors[violation.code].message,
    data: { field: violation.field, reason: violation.reason, ...violation.data },
  });
}

/**
 * 下一次最早可上传时刻（`max(now, periodEnd)` 向上取整到下一个 5 分钟边界）。
 *
 * @param now - 服务端当前时刻
 * @param periodEnd - 本次周期终点
 * @returns RFC 3339 时刻
 */
function nextEligibleAt(now: Date, periodEnd: Date): string {
  const anchor = Math.max(now.getTime(), periodEnd.getTime());
  const step = BUCKET_MINUTES * 60_000;
  return new Date(Math.ceil(anchor / step) * step).toISOString();
}

/**
 * 载荷指纹（幂等「同键同体」判定）。
 *
 * @param body - 已校验载荷的稳定 JSON
 * @returns sha256 hex
 */
function payloadHash(body: unknown): string {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify(body)).digest("hex");
}

/** 统计域处理器 */
export const statsProcedures = {
  logUplink: impl.logUplink.handler(async ({ context }) => {
    takeRateLimit(
      UPLINK_LIMIT,
      context.device.deviceId,
      context.resHeaders,
      "LOG_UPLINK_RATE_LIMITED",
    );
    // 只读恒值：白名单与上限的唯一真源在 `stats-policy.ts`，此处不得再写字面量
    return {
      rawLogUplink: false as const,
      aggregateUplink: true as const,
      allowedAggregateFields: [...ALLOWED_AGGREGATE_FIELDS],
      forbiddenFields: [...FORBIDDEN_FIELDS],
      retentionOptions: [...RETENTION_OPTIONS],
      defaultRetention: DEFAULT_RETENTION,
      domainKAnonymity: DOMAIN_K_ANONYMITY,
      uploadLimits: { ...STATS_UPLOAD_LIMITS },
      statsPolicyVersion: STATS_POLICY_VERSION,
      statsConsentVersion: STATS_CONSENT_VERSION,
    };
  }),

  uploadAggregate: impl.uploadAggregate.handler(async ({ input, context }) => {
    const device = context.device;
    takeRateLimit(UPLOAD_LIMIT, device.deviceId, context.resHeaders, "STATS_UPLOAD_RATE_LIMITED");
    await assertConsent(device.deviceId, device.consentEpoch);

    const now = new Date();
    const validation = validateAggregatePayload(input, now);
    if (!validation.ok) throw violationError(validation.violation);

    try {
      return await persistAggregate(device, validation, now);
    } catch (error) {
      if (error instanceof IdempotencyDomainError) {
        throw new ORPCError(STATS_ERROR_CODES.replay, {
          message: statsErrors[STATS_ERROR_CODES.replay].message,
          data: { reason: "idempotency_key_conflict" },
        });
      }
      throw error;
    }
  }),
} as const;

/** 上传响应体（与契约 output 同形） */
type UploadBody = {
  accepted: true;
  acceptedDomains: number;
  acceptedIps: number;
  duplicates: number;
  serverRetentionDays: number;
  nextEligibleAt: string;
};

/** 设备主体（写入所需字段） */
interface UploadDevice {
  deviceId: string;
  accountId: string | null;
}

/**
 * 幂等写入一个聚合周期。
 *
 * @param device - 设备主体
 * @param validation - 已校验载荷与体积
 * @param now - 服务端当前时刻
 * @returns 响应体（回放时 `duplicates=1`）
 */
async function persistAggregate(
  device: UploadDevice,
  validation: { payload: AggregatePayload; bytes: number },
  now: Date,
): Promise<UploadBody> {
  const { payload, bytes } = validation;
  const key = `${payload.periodStart.toISOString()}|${payload.periodEnd.toISOString()}`;
  const result = await runIdempotent({
    scope: device.deviceId,
    endpoint: UPLOAD_ENDPOINT,
    key,
    requestHash: payloadHash({ ...payload, bytes }),
    ttlMs: IDEMPOTENCY_TTL_MS,
    now,
    run: (client) => writePeriod(device, payload, bytes, key, now, client),
  });
  // 幂等回放：APP §3.9「同键重传返回同一结果并把 duplicates 置 1」
  return result.replayed ? { ...result.body, duplicates: 1 } : result.body;
}

/**
 * 事务内写入周期 + 审计。
 *
 * @param device - 设备主体
 * @param payload - 已校验载荷
 * @param bytes - 请求体字节数
 * @param key - 幂等键（`periodStart|periodEnd`）
 * @param now - 服务端当前时刻
 * @param client - 事务客户端
 * @returns 幂等结果载荷
 */
async function writePeriod(
  device: UploadDevice,
  payload: AggregatePayload,
  bytes: number,
  key: string,
  now: Date,
  client: DbClient,
): Promise<{ code: string; body: UploadBody }> {
  const written = await upsertStatsPeriod({
    deviceId: device.deviceId,
    accountId: device.accountId,
    payload,
    bytes,
    now,
    client,
  });
  await writeOperationAudit({
    action: "stats.aggregate-upload",
    resource: "stats_period",
    targetId: `${device.deviceId}@${key}`,
    summary: "上报聚合统计周期",
    actorRole: "app-device",
    status: "success",
    metadata: {
      periodStart: payload.periodStart.toISOString(),
      totalQueries: payload.totalQueries,
      domainCount: payload.topDomains.length,
      ipCount: payload.topIps.length,
      bytes,
    },
  });
  return {
    code: "OK",
    body: {
      accepted: true,
      acceptedDomains: payload.topDomains.length,
      acceptedIps: payload.topIps.length,
      duplicates: written.duplicate ? 1 : 0,
      serverRetentionDays: STATS_RETENTION_DAYS,
      nextEligibleAt: nextEligibleAt(now, payload.periodEnd),
    },
  };
}
