/**
 * 反馈域处理器（P3-04：API-48 `POST /api/v1/feedback`）。
 *
 * 裁决顺序固定：通道 → 设备声明 → 频控 → 诊断通道 → 字段 → 日限额 → 幂等 → 落库。
 * 幂等键由端侧 `clientFeedbackId`（UUIDv7）决定，窗口 24 小时。
 *
 * @remarks
 * `EC-47`（生成诊断包需单独同意）不在服务端判定：CP 只持有诊断上传通道开关，
 * 没有「诊断同意」状态（差异入册集成方案 §7.20）。
 */
import { ORPCError, implement } from "@orpc/server";

import {
  countFeedbackSince,
  createFeedback,
  readFeedbackByClientId,
  type FeedbackRecord,
} from "@/data/app-feedback";
import { readDiagnosticBundle } from "@/data/diagnostic-bundles";
import {
  FEEDBACK_DAILY_MAX,
  FEEDBACK_IDEMPOTENCY_TTL_MS,
  FEEDBACK_RATE_LIMIT_MAX,
  FEEDBACK_RATE_WINDOW_MS,
  validateFeedbackRequest,
  type FeedbackViolation,
} from "@/lib/contract/feedback";
import { prefixedId } from "@/lib/contract/id";
import { createSlidingWindowLimiter, RateLimitExceeded } from "@/lib/contract/rate-limit";
import type { Context } from "@/server/context";

import { deviceOrAccountAuthMiddleware, type EitherAuthOutContext } from "../devices/middleware";
import { diagnosticsUploadEnabled } from "../diagnostics/procedures";
import { FEEDBACK_ERROR_CODES, feedbackErrors, feedbackContract } from "./contracts";

/** 频控（3 次/分钟/设备） */
const SUBMIT_LIMIT = createSlidingWindowLimiter({
  limit: FEEDBACK_RATE_LIMIT_MAX,
  windowMs: FEEDBACK_RATE_WINDOW_MS,
});

/** 清空频控桶（仅测试） */
export function resetFeedbackRateLimits(): void {
  SUBMIT_LIMIT.reset();
}

const impl = implement(feedbackContract).$context<Context>().use(deviceOrAccountAuthMiddleware);

/** 调用方（设备 + 可选账号） */
interface FeedbackCaller {
  /** 提交设备 */
  deviceId: string;
  /** 归属账号（游客设备为空） */
  accountId: string | null;
}

/**
 * 构造域错误。
 *
 * @param code - 错误码
 * @param message - 对外文案
 * @param data - 附加数据（禁正文、邮箱与 traceId）
 * @returns oRPC 错误
 */
function domainError(
  code: string,
  message: string,
  data: Record<string, unknown> = {},
): ORPCError<string, Record<string, unknown>> {
  return new ORPCError(code, { message, data });
}

/**
 * 422 `EC-55`（字段值非法）。
 *
 * @param field - 字段名
 * @param reason - 原因
 * @returns oRPC 错误
 */
function invalidField(field: string, reason: string): ORPCError<string, Record<string, unknown>> {
  return domainError(FEEDBACK_ERROR_CODES.paramInvalid, "字段值非法", { field, reason });
}

/**
 * 按校验结果抛对应错误码（缺字段 400 `EC-54`，值非法 422 `EC-55`）。
 *
 * @param violation - 首个违约
 * @returns 永不到达（抛出）
 */
function raiseViolation(violation: FeedbackViolation): never {
  if (violation.code === "EC-54") {
    throw domainError(
      FEEDBACK_ERROR_CODES.malformed,
      feedbackErrors[FEEDBACK_ERROR_CODES.malformed].message,
      violation.reason === undefined
        ? { field: violation.field }
        : { field: violation.field, reason: violation.reason },
    );
  }
  throw domainError(
    FEEDBACK_ERROR_CODES.paramInvalid,
    feedbackErrors[FEEDBACK_ERROR_CODES.paramInvalid].message,
    violation.reason === undefined
      ? { field: violation.field }
      : { field: violation.field, reason: violation.reason },
  );
}

/**
 * 解析调用方：账号通道必须带 `deviceId` 声明（缺失 403 `EC-29`）。
 *
 * @param context - oRPC 上下文
 * @returns 设备与账号
 */
async function resolveFeedbackCaller(
  context: Context & Partial<EitherAuthOutContext>,
): Promise<FeedbackCaller> {
  const device = context.device ?? null;
  if (device !== null) return { deviceId: device.deviceId, accountId: device.accountId };

  const app = context.app ?? null;
  if (app === null) {
    throw domainError(FEEDBACK_ERROR_CODES.notAuthenticated, "未携带任何有效凭证");
  }
  if (app.deviceId === null) {
    throw domainError(
      FEEDBACK_ERROR_CODES.forbidden,
      feedbackErrors[FEEDBACK_ERROR_CODES.forbidden].message,
      {
        reason: "device_claim_missing",
      },
    );
  }
  return { deviceId: app.deviceId, accountId: app.userId };
}

/**
 * 当前 UTC 自然日零点。
 *
 * @param now - 当前时刻
 * @returns 当日 0 点
 */
function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * 分钟频控（3 次/分钟，超限 429 `EC-05`）。
 *
 * @param deviceId - 设备
 * @param resHeaders - 响应头
 */
function takeMinuteSlot(deviceId: string, resHeaders: Headers | undefined): void {
  try {
    SUBMIT_LIMIT.take(deviceId);
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    resHeaders?.set("retry-after", String(error.retryAfter));
    throw domainError(
      FEEDBACK_ERROR_CODES.rateLimited,
      feedbackErrors[FEEDBACK_ERROR_CODES.rateLimited].message,
      {
        code: "FEEDBACK_RATE_LIMITED",
        retryAfter: error.retryAfter,
      },
    );
  }
}

/**
 * 日限额（10 次/天/设备，超限 429 `EC-62`，不可原地重试）。
 *
 * @param deviceId - 设备
 * @param now - 当前时刻
 * @param resHeaders - 响应头
 */
async function assertDailyQuota(
  deviceId: string,
  now: Date,
  resHeaders: Headers | undefined,
): Promise<void> {
  const used = await countFeedbackSince({ deviceId, since: utcDayStart(now) });
  if (used < FEEDBACK_DAILY_MAX) return;
  const nextDay = utcDayStart(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  const retryAfter = Math.max(1, Math.ceil((nextDay.getTime() - now.getTime()) / 1000));
  resHeaders?.set("retry-after", String(retryAfter));
  throw domainError(
    FEEDBACK_ERROR_CODES.dailyLimited,
    feedbackErrors[FEEDBACK_ERROR_CODES.dailyLimited].message,
    { code: "FEEDBACK_RATE_LIMITED", window: "daily", limit: FEEDBACK_DAILY_MAX, retryAfter },
  );
}

/**
 * 响应投影。
 *
 * @param record - 落库记录
 * @param replayed - 是否幂等重放
 * @returns 契约响应体
 */
function present(record: FeedbackRecord, replayed: boolean) {
  return {
    feedbackId: record.id,
    status: "received" as const,
    createdAt: record.createdAt.toISOString(),
    diagnosticsIncluded: record.includeDiagnostics,
    replayed,
  };
}

/** 提交反馈处理器 */
export const submitFeedback = impl.submitFeedback.handler(async ({ input, context }) => {
  const caller = await resolveFeedbackCaller(context);
  const now = new Date();

  takeMinuteSlot(caller.deviceId, context.resHeaders);

  const diagnosticsEnabled = await diagnosticsUploadEnabled();
  const checked = validateFeedbackRequest(input, { diagnosticsEnabled });
  if (!checked.ok) raiseViolation(checked.violation);
  const request = checked.value;

  if (request.includeDiagnostics && request.diagnosticBundleId !== null) {
    const bundle = await readDiagnosticBundle({
      id: request.diagnosticBundleId,
      deviceId: caller.deviceId,
    });
    if (bundle === null) throw invalidField("diagnosticBundleId", "not_found");
  }

  await assertDailyQuota(caller.deviceId, now, context.resHeaders);

  const replay = await readFeedbackByClientId({
    deviceId: caller.deviceId,
    clientFeedbackId: request.clientFeedbackId,
    since: new Date(now.getTime() - FEEDBACK_IDEMPOTENCY_TTL_MS),
  });
  if (replay !== null) return present(replay, true);

  const record = await createFeedback({
    id: prefixedId("feedback"),
    deviceId: caller.deviceId,
    accountId: caller.accountId,
    clientFeedbackId: request.clientFeedbackId,
    category: request.category,
    content: request.content,
    contactEmail: request.contactEmail,
    page: request.page,
    includeDiagnostics: request.includeDiagnostics,
    diagnosticBundleId: request.diagnosticBundleId,
    traceId: request.traceId,
    appVersion: request.appVersion,
    os: request.os,
    locale: request.locale,
  });
  return present(record, false);
});

/** 反馈域路由（API-48 提交反馈） */
export const feedbackProcedures = { submitFeedback };
