/**
 * 统计同意写入限流（APP `04_统计与隐私.md` API-75 V-75-10：10 次/分钟/设备）。
 *
 * 与心跳同口径（`lib/contract/rate-limit.ts`），仅子码不同：
 * `data.code = STATS_CONSENT_RATE_LIMITED`，端侧据此与心跳限流分开倒计时。
 */
import { ORPCError } from "@orpc/server";

import {
  createSlidingWindowLimiter,
  RateLimitExceeded,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/** 每分钟允许的同意写入次数 */
export const CONSENT_RATE_LIMIT = 10;
/** 限流窗口（毫秒） */
export const CONSENT_RATE_WINDOW_MS = 60_000;
/** 稳定子错误码 */
export const CONSENT_RATE_LIMITED_CODE = "STATS_CONSENT_RATE_LIMITED";

const limiter = createSlidingWindowLimiter({
  limit: CONSENT_RATE_LIMIT,
  windowMs: CONSENT_RATE_WINDOW_MS,
});

/**
 * 同意写入限流判定。
 *
 * @param deviceId - 令牌主体设备
 * @param now - 当前时间（测试注入）
 * @param resHeaders - 响应头（写标准 RateLimit-* 与 Retry-After）
 * @throws {@link ORPCError} `RATE_LIMITED`：超过 10 次/分钟
 */
export function assertConsentRateLimit(
  deviceId: string,
  now = Date.now(),
  resHeaders?: Headers,
): void {
  try {
    const { remaining } = limiter.take(deviceId, now);
    writeRateLimitHeaders(resHeaders, CONSENT_RATE_LIMIT, CONSENT_RATE_WINDOW_MS, now, remaining);
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    writeRateLimitHeaders(
      resHeaders,
      CONSENT_RATE_LIMIT,
      CONSENT_RATE_WINDOW_MS,
      now,
      0,
      error.retryAfter,
    );
    throw new ORPCError(DEVICE_ERROR_CODES.rateLimited, {
      message: deviceErrors[DEVICE_ERROR_CODES.rateLimited].message,
      data: { code: CONSENT_RATE_LIMITED_CODE, retryAfter: error.retryAfter },
    });
  }
}

/** 清空桶（仅测试使用） */
export function resetConsentRateLimit(): void {
  limiter.reset();
}
