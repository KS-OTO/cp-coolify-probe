/**
 * 心跳 per-device 限流（APP `02_设备与邀请.md` API-62：12 次/分钟/设备）。
 *
 * 与 rule-data 读限流同口径：单进程内存滑窗（实现在 `lib/contract/rate-limit.ts`），
 * 失败码 `RATE_LIMITED`（HTTP 429，由 `DEVICE_ERROR_STATUS_MAP` 映射），
 * `data.code = HEARTBEAT_RATE_LIMITED` 供端侧与其它 429 区分；
 * `Retry-After`/`RateLimit-*` 写响应头（插件缺失时安全跳过）。
 *
 * 以设备维度分桶：同出口 IP 的多设备互不挤占；额度只约束心跳放大，不改鉴权语义。
 */
import { ORPCError } from "@orpc/server";

import {
  createSlidingWindowLimiter,
  RateLimitExceeded,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/** 每分钟允许的心跳次数（APP API-62） */
export const HEARTBEAT_RATE_LIMIT = 12;
/** 限流窗口（毫秒） */
export const HEARTBEAT_RATE_WINDOW_MS = 60_000;
/** 稳定子错误码（客户端据此区分心跳限流） */
export const HEARTBEAT_RATE_LIMITED_CODE = "HEARTBEAT_RATE_LIMITED";

const limiter = createSlidingWindowLimiter({
  limit: HEARTBEAT_RATE_LIMIT,
  windowMs: HEARTBEAT_RATE_WINDOW_MS,
});

/**
 * 心跳限流判定（滑动窗口，超出额度抛 429）。
 *
 * @param deviceId - 令牌主体设备（不接受请求体指定）
 * @param now - 当前时间（测试注入）
 * @param resHeaders - 响应头（写标准 RateLimit-* 与 Retry-After）
 * @throws {@link ORPCError} `RATE_LIMITED`：超过 12 次/分钟
 */
export function assertHeartbeatRateLimit(
  deviceId: string,
  now = Date.now(),
  resHeaders?: Headers,
): void {
  try {
    const { remaining } = limiter.take(deviceId, now);
    writeRateLimitHeaders(
      resHeaders,
      HEARTBEAT_RATE_LIMIT,
      HEARTBEAT_RATE_WINDOW_MS,
      now,
      remaining,
    );
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    writeRateLimitHeaders(
      resHeaders,
      HEARTBEAT_RATE_LIMIT,
      HEARTBEAT_RATE_WINDOW_MS,
      now,
      0,
      error.retryAfter,
    );
    throw new ORPCError(DEVICE_ERROR_CODES.rateLimited, {
      message: deviceErrors[DEVICE_ERROR_CODES.rateLimited].message,
      data: { code: HEARTBEAT_RATE_LIMITED_CODE, retryAfter: error.retryAfter },
    });
  }
}

/** 清空桶（仅测试使用：跨用例共享进程内状态） */
export function resetHeartbeatRateLimit(): void {
  limiter.reset();
}
