/**
 * /api/v1 读端点 per-token 限流（Phase 7，A-25 同源）。
 *
 * 口径：``users.id`` 维度 100 次/分钟（{@linkcode RULE_DATA_READ_RATE_LIMIT}）。
 * 忽略客户端可轮换的 `X-Device-Id`，避免通过换头绕过桶。
 * 以 token 主体而非 IP 分桶——同一出口 IP 的多台设备/多用户互不挤占；额度只约束
 * 读放大（list / download 预签名），不改鉴权语义。
 *
 * 失败码稳定：`RATE_LIMITED`（HTTP 429，由 COMMON_ERROR_STATUS_MAP 映射），
 * `data.code = READ_RATE_LIMITED` 供客户端区分读写限流；不回报 token 任何片段。
 *
 * @remarks 单进程内存滑窗（与写限流同口径）；多实例部署时按实例计，后续换共享
 * 限流器（Redis）仅替换本文件实现，调用方签名不变。
 */
import { ORPCError } from "@orpc/server";

import { RULE_DATA_READ_RATE_LIMIT, RULE_DATA_READ_WINDOW_MS } from "./quota";

/** 稳定子错误码（客户端据此区分读端点限流） */
export const RULE_DATA_READ_RATE_LIMITED_CODE = "READ_RATE_LIMITED";

/** 进程内滑窗桶：key = `users.id` */
const readBuckets = new Map<string, number[]>();

/** 桶数量上限（token 轮换/多设备增长下防无界内存；超限时先清理过期桶） */
const MAX_TRACKED_BUCKETS = 5_000;

/** 限流身份（与 AppAuthContext 消费字段对齐，避免依赖中间件类型） */
export interface ReadRateLimitIdentity {
  userId: string;
  deviceId: string | null;
}

/**
 * 构造分桶键。
 *
 * @param identity - token 主体
 * @returns 稳定的桶键
 */
export function buildReadRateLimitKey(identity: ReadRateLimitIdentity): string {
  return identity.userId;
}

/** 清理窗口内无请求的桶（仅在桶数量超限时触发，均摊成本可忽略） */
function pruneExpiredBuckets(now: number): void {
  const windowStart = now - RULE_DATA_READ_WINDOW_MS;
  for (const [key, bucket] of readBuckets) {
    const last = bucket[bucket.length - 1];
    if (last === undefined || last <= windowStart) readBuckets.delete(key);
  }
}

/**
 * 读端点限流判定（滑动窗口，命中额度抛 429）。
 *
 * @param identity - token 主体
 * @param now - 当前时间（测试注入；缺省 `Date.now()`）
 * @param resHeaders - 响应头（写标准 RateLimit-* 与 Retry-After）
 * @throws ORPCError RATE_LIMITED 超出 100 次/分钟
 */
export function assertReadRateLimit(
  identity: ReadRateLimitIdentity,
  now = Date.now(),
  resHeaders?: Headers,
): void {
  const key = buildReadRateLimitKey(identity);
  const windowStart = now - RULE_DATA_READ_WINDOW_MS;
  const bucket = (readBuckets.get(key) ?? []).filter((timestamp) => timestamp > windowStart);
  const remaining = Math.max(0, RULE_DATA_READ_RATE_LIMIT - bucket.length);
  if (resHeaders) {
    resHeaders.set("ratelimit-limit", String(RULE_DATA_READ_RATE_LIMIT));
    resHeaders.set("ratelimit-remaining", String(remaining));
    resHeaders.set("ratelimit-reset", String(Math.ceil((now + RULE_DATA_READ_WINDOW_MS) / 1000)));
  }
  if (bucket.length >= RULE_DATA_READ_RATE_LIMIT) {
    readBuckets.set(key, bucket);
    if (resHeaders) {
      const oldest = bucket[0] ?? now;
      resHeaders.set(
        "retry-after",
        String(Math.max(1, Math.ceil((oldest + RULE_DATA_READ_WINDOW_MS - now) / 1000))),
      );
    }
    throw new ORPCError("RATE_LIMITED", {
      message: "触发限流",
      data: { code: RULE_DATA_READ_RATE_LIMITED_CODE },
    });
  }
  bucket.push(now);
  readBuckets.set(key, bucket);
  if (readBuckets.size > MAX_TRACKED_BUCKETS) pruneExpiredBuckets(now);
}

/**
 * 清空进程内限流状态。
 *
 * @remarks 仅供测试隔离（生产路由不调用）；避免跨用例共享窗口计数。
 */
export function resetReadRateLimitState(): void {
  readBuckets.clear();
}
