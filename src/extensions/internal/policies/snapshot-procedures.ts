/**
 * 策略快照过程实现（P2-05 / APP API-68）。
 *
 * 顺序：设备通道鉴权 → 归属校验（403 不泄露存在性）→ 读频控 → 组装快照 →
 * 条件请求比较（命中即置标记头，由挂载点改写为 304 空体）。
 */
import { ORPCError, implement } from "@orpc/server";

import { readPolicySnapshot, type PolicySnapshotRecord } from "@/data/policy-snapshot";
import { deviceAuthMiddleware } from "@/extensions/internal/devices/middleware";
import {
  SNAPSHOT_ERROR_CODES,
  snapshotContract,
  snapshotErrors,
} from "@/extensions/internal/policies/snapshot-contracts";
import { resolveSnapshotState } from "@/extensions/internal/policies/snapshot-state";
import {
  MIN_APP_VERSION,
  SNAPSHOT_INCLUDES,
  isSafeSelectionPath,
  matchesIfNoneMatch,
  sectionsForInclude,
  type AdvancedSettings,
  type ResolverSettings,
  type SnapshotSection,
} from "@/lib/contract/policy-snapshot";
import {
  RateLimitExceeded,
  createSlidingWindowLimiter,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";
import { CONDITIONAL_NOT_MODIFIED_HEADER } from "@/lib/http/contract-response";
import type { Context } from "@/server/context";

/** 读频控：60 次/分钟/设备 */
const READ_LIMIT = createSlidingWindowLimiter({ limit: 60, windowMs: 60_000 });

/** 重置读频控（测试接缝） */
export function resetSnapshotRateLimits(): void {
  READ_LIMIT.reset();
}

/**
 * 构造错误（错误码取冻结目录，消息取契约定义）。
 *
 * @param code - 错误码键
 * @param data - 附加数据面
 * @returns 可抛出的 `ORPCError`
 */
function snapshotError(
  code: keyof typeof SNAPSHOT_ERROR_CODES,
  data: Record<string, unknown> = {},
): ORPCError<string, Record<string, unknown>> {
  const literal = SNAPSHOT_ERROR_CODES[code];
  const shape = snapshotErrors[literal];
  return new ORPCError(literal, { message: shape?.message ?? "请求失败", data });
}

/**
 * 写响应头（`resHeaders` 在无响应插件时为 undefined）。
 *
 * @param context - 请求上下文
 * @param name - 头名
 * @param value - 头值
 */
function setHeader(context: Context, name: string, value: string): void {
  context.resHeaders?.set(name, value);
}

/**
 * 读频控（超限抛 429）。
 *
 * @param context - 请求上下文（取 `device` 与 `resHeaders`）
 * @param now - 当前时刻
 */
function enforceReadLimit(context: Context & { device: { deviceId: string } }, now: number): void {
  try {
    const { remaining } = READ_LIMIT.take(context.device.deviceId, now);
    writeRateLimitHeaders(
      context.resHeaders,
      READ_LIMIT.limit,
      READ_LIMIT.windowMs,
      now,
      remaining,
    );
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    writeRateLimitHeaders(
      context.resHeaders,
      READ_LIMIT.limit,
      READ_LIMIT.windowMs,
      now,
      0,
      error.retryAfter,
    );
    throw snapshotError("rateLimited", {
      code: "SNAPSHOT_READ_RATE_LIMITED",
      retryAfter: error.retryAfter,
    });
  }
}

/**
 * 归一 `include` 参数。
 *
 * @param include - 入参（未声明或非法值按 `both`）
 * @returns 生效的分段集合
 */
function resolveSections(include: string | undefined): readonly SnapshotSection[] {
  const effective = SNAPSHOT_INCLUDES.find((value) => value === include) ?? "both";
  return sectionsForInclude(effective);
}

/**
 * 组装分段响应体（`ETag` 由 `resolveSnapshotState` 对完整对象投影生成，与分段无关）。
 *
 * @param snapshot - 读模型
 * @param sections - 生效分段
 * @param resolver - 归一后的解析器设置
 * @param advancedSettings - 高级设置
 * @returns 分段响应体
 */
function buildBody(
  snapshot: PolicySnapshotRecord,
  sections: readonly SnapshotSection[],
  resolver: ResolverSettings,
  advancedSettings: AdvancedSettings,
): Record<string, unknown> {
  const includesPolicy = sections.includes("policy");
  const includesAdvanced = sections.includes("advanced");
  const includesSelection = sections.includes("selection");

  return {
    ...(includesPolicy ? { networkPolicy: resolver } : {}),
    ...(includesAdvanced ? { advancedSettings } : {}),
    ...(includesSelection ? { selection: snapshot.selection } : {}),
  };
}

const impl = implement(snapshotContract).$context<Context>().use(deviceAuthMiddleware);

/** 策略快照路由（与 P2-01 写路由合并到 `policiesRouter`） */
export const snapshotProcedures = {
  getPolicySnapshot: impl.getPolicySnapshot.handler(async ({ input, context }) => {
    const snapshot = await readPolicySnapshot(input.policyId);
    // 不存在与跨集同响应：不泄露策略存在性
    if (snapshot === null || snapshot.accountId !== context.device.accountId) {
      throw snapshotError("forbidden");
    }

    const now = Date.now();
    enforceReadLimit(context, now);

    if (snapshot.selection.some((item) => !isSafeSelectionPath(item.path))) {
      throw snapshotError("forbidden");
    }

    const sections = resolveSections(input.include);
    const { resolver, advancedSettings, etag } = resolveSnapshotState(snapshot);
    const body = buildBody(snapshot, sections, resolver, advancedSettings);
    const generatedAt = new Date().toISOString();

    setHeader(context, "etag", etag);
    setHeader(context, "x-policy-revision", String(snapshot.policyRevision));
    setHeader(context, "cache-control", "private, no-cache");

    const ifNoneMatch = context.headers.get("if-none-match") ?? input.ifNoneMatch ?? null;
    const base = {
      policyRevision: snapshot.policyRevision,
      etag,
      minAppVersion: MIN_APP_VERSION,
      entriesCount: snapshot.entriesCount,
      entriesRevision: snapshot.entriesRevision,
      mergeSpecVersion: snapshot.mergeSpecVersion,
      generatedAt,
      selectionSnapshotAt: generatedAt,
    };

    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      // 挂载点据此把 200 改写成 304 空体
      setHeader(context, CONDITIONAL_NOT_MODIFIED_HEADER, "1");
      return { ...base, notModified: true };
    }

    return { ...base, ...body, notModified: false };
  }),
};
