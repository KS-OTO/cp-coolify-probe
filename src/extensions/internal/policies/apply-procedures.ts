/**
 * 策略应用回执过程实现（P2-07 / APP API-69）。
 *
 * 顺序：设备令牌鉴权 → 归属校验（403 不泄露存在性）→ 语义校验（422）→
 * 版本/`ETag` 比对（409）→ 频控（429）→ 覆盖写回执 → 审计。
 */
import { ORPCError, implement } from "@orpc/server";

import { upsertApplyReport } from "@/data/policy-apply";
import { readPolicySnapshot, type PolicySnapshotRecord } from "@/data/policy-snapshot";
import { POLICY_APPLY_RESULTS, type PolicyApplyResult } from "@/db/schema/policy-apply";
import { deviceAuthMiddleware } from "@/extensions/internal/devices/middleware";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import {
  APPLY_CLOCK_SKEW_MS,
  APPLY_DURATION_MAX_MS,
  APPLY_ERROR_CODES,
  APPLY_REPORT_NEXT_CHECK_SECONDS,
  APPLY_REPORT_RATE_LIMIT,
  applyContract,
  applyErrors,
} from "@/extensions/internal/policies/apply-contracts";
import { resolveSnapshotState } from "@/extensions/internal/policies/snapshot-state";
import { invalidField, takeRateLimit } from "@/extensions/internal/shared/app-write";
import { createSlidingWindowLimiter } from "@/lib/contract/rate-limit";
import type { Context } from "@/server/context";
/** 结果枚举守卫 */
function parseResult(raw: string): PolicyApplyResult {
  const result = POLICY_APPLY_RESULTS.find((value) => value === raw);
  if (!result) {
    throw invalidField(APPLY_ERROR_CODES.invalidField, "result");
  }
  return result;
}

/**
 * 非 `applied` 必须带 `errorCode`（API-69 校验段）。
 *
 * @param result - 四态结果
 * @param raw - 端侧上报的错误码
 * @returns `applied` 恒 null，其余为上报值
 */
function resolveErrorCode(result: PolicyApplyResult, raw: string | undefined): string | null {
  if (result === "applied") return null;
  if (raw === undefined || raw.trim() === "") {
    throw applyError("missingField", { field: "errorCode", result });
  }
  return raw;
}

/**
 * 解析端侧应用时刻并做时钟窗校验。
 *
 * @param raw - ISO 时间串
 * @param now - 服务端当前时刻
 * @returns 端侧时刻
 */
function parseAppliedAt(raw: string, now: Date): Date {
  const appliedAt = new Date(raw);
  if (Number.isNaN(appliedAt.getTime())) {
    throw invalidField(APPLY_ERROR_CODES.invalidField, "appliedAt");
  }
  if (appliedAt.getTime() - now.getTime() > APPLY_CLOCK_SKEW_MS) {
    throw applyError("clockSkew", { maxSkewMs: APPLY_CLOCK_SKEW_MS });
  }
  return appliedAt;
}

/**
 * 耗时与冲突计数范围校验。
 *
 * @param durationMs - 端侧应用耗时
 * @param conflictCount - 冲突条数
 */
function assertMetrics(durationMs: number, conflictCount: number): void {
  if (durationMs < 0 || durationMs > APPLY_DURATION_MAX_MS) {
    throw invalidField(APPLY_ERROR_CODES.invalidField, "durationMs");
  }
  if (conflictCount < 0) {
    throw invalidField(APPLY_ERROR_CODES.invalidField, "conflictCount");
  }
}

/**
 * 版本与 `ETag` 双比对（任一不符即 409，随附服务端版本）。
 *
 * @param snapshot - 服务端策略读模型
 * @param revision - 端侧上报版本
 * @param etag - 端侧上报 `ETag`
 * @returns 服务端计算的 `ETag`
 */
function assertRevision(snapshot: PolicySnapshotRecord, revision: number, etag: string): string {
  const serverEtag = resolveSnapshotState(snapshot).etag;
  if (revision !== snapshot.policyRevision || normalizeEtag(etag) !== normalizeEtag(serverEtag)) {
    throw applyError("conflict", {
      reason: "policy_revision_conflict",
      serverRevision: snapshot.policyRevision,
    });
  }
  return serverEtag;
}

/**
 * 落库回执（依赖异常统一转 `EC-901`）。
 *
 * @returns 写入结果
 */
async function writeReport(args: {
  deviceId: string;
  policyId: string;
  accountId: string;
  revision: number;
  etag: string;
  result: PolicyApplyResult;
  errorCode: string | null;
  appliedAt: Date;
  durationMs: number;
  conflictCount: number;
  now: Date;
}): Promise<{ replayed: boolean }> {
  try {
    return await upsertApplyReport(args);
  } catch (error) {
    // 依赖不可用统一 EC-901（EC-84 只表示端侧应用失败，不复用）
    throw applyError("unavailable", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
}

/** 频控：6 次/分钟/设备 */
const WRITE_LIMIT = createSlidingWindowLimiter({
  limit: APPLY_REPORT_RATE_LIMIT,
  windowMs: 60_000,
});

/** 重置频控（测试接缝） */
export function resetApplyRateLimits(): void {
  WRITE_LIMIT.reset();
}

/**
 * 按冻结目录抛错。
 *
 * @param code - 错误码键
 * @param data - 附加数据面
 * @returns 可抛出的 `ORPCError`
 */
function applyError(
  code: keyof typeof APPLY_ERROR_CODES,
  data: Record<string, unknown> = {},
): ORPCError<string, Record<string, unknown>> {
  const literal = APPLY_ERROR_CODES[code];
  const shape = applyErrors[literal];
  return new ORPCError(literal, { message: shape?.message ?? "请求失败", data });
}

/**
 * 去掉弱校验器前缀后比较 `ETag`。
 *
 * @param value - 任一侧 `ETag`
 * @returns 去前缀的值
 */
function normalizeEtag(value: string): string {
  return value.startsWith("W/") ? value.slice(2) : value;
}

const impl = implement(applyContract).$context<Context>().use(deviceAuthMiddleware);

/** 策略应用回执路由（合并到 `policiesRouter`） */
export const applyProcedures = {
  reportPolicyApply: impl.reportPolicyApply.handler(async ({ input, context }) => {
    const snapshot = await readPolicySnapshot(input.policyId);
    // 不存在与跨集同响应：不泄露策略存在性
    if (snapshot === null || snapshot.accountId !== context.device.accountId) {
      throw applyError("forbidden");
    }

    const result = parseResult(input.result);
    const errorCode = resolveErrorCode(result, input.errorCode);
    const now = new Date();
    const appliedAt = parseAppliedAt(input.appliedAt, now);
    assertMetrics(input.durationMs, input.conflictCount);
    const etag = assertRevision(snapshot, input.policyRevision, input.etag);

    takeRateLimit(
      WRITE_LIMIT,
      {
        notAuthenticated: APPLY_ERROR_CODES.notAuthenticated,
        forbidden: APPLY_ERROR_CODES.forbidden,
        invalidField: APPLY_ERROR_CODES.invalidField,
        replay: APPLY_ERROR_CODES.conflict,
        rateLimited: APPLY_ERROR_CODES.rateLimited,
      },
      context.device.deviceId,
      context.resHeaders,
      "APPLY_REPORT_RATE_LIMITED",
    );

    const written = await writeReport({
      deviceId: context.device.deviceId,
      policyId: snapshot.policyId,
      accountId: snapshot.accountId,
      revision: input.policyRevision,
      etag,
      result,
      errorCode,
      appliedAt,
      durationMs: input.durationMs,
      conflictCount: input.conflictCount,
      now,
    });

    await writeOperationAudit({
      action: "policy.apply-report",
      resource: "rule_set",
      targetId: snapshot.policyId,
      summary: `应用回执 r${input.policyRevision} ${result}`,
      actorRole: "app-device",
      status: "success",
      metadata: {
        revision: input.policyRevision,
        result,
        replayed: written.replayed,
        durationMs: input.durationMs,
        conflictCount: input.conflictCount,
      },
    });

    return {
      accepted: true,
      replayed: written.replayed,
      serverRevision: snapshot.policyRevision,
      nextCheckAfterSeconds: APPLY_REPORT_NEXT_CHECK_SECONDS,
    };
  }),
};
