/**
 * 设备动作限流（APP `02_设备与邀请.md:257`：5 次/分钟/主体）。
 *
 * 与心跳同口径（`lib/contract/rate-limit.ts`），仅额度与子码不同：
 * `data.code = DEVICE_ACTION_RATE_LIMITED`，主控按账号、子设备按设备维度计数，端侧据此单独倒计时。
 */
import { ORPCError } from "@orpc/server";

import {
  createSlidingWindowLimiter,
  RateLimitExceeded,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/** 每分钟允许的设备动作次数 */
export const DEVICE_ACTION_RATE_LIMIT = 5;
/** 限流窗口（毫秒） */
export const DEVICE_ACTION_RATE_WINDOW_MS = 60_000;
/** 稳定子错误码 */
export const DEVICE_ACTION_RATE_LIMITED_CODE = "DEVICE_ACTION_RATE_LIMITED";

const limiter = createSlidingWindowLimiter({
  limit: DEVICE_ACTION_RATE_LIMIT,
  windowMs: DEVICE_ACTION_RATE_WINDOW_MS,
});

/**
 * 设备动作限流判定。
 *
 * @param subject - 主体键（`acct:账号` 或 `dev:设备`）
 * @param now - 当前时间（测试注入）
 * @param resHeaders - 响应头（写标准 RateLimit-* 与 Retry-After）
 * @throws {@link ORPCError} `RATE_LIMITED`：超过 5 次/分钟
 */
export function assertDeviceActionRateLimit(
  subject: string,
  now = Date.now(),
  resHeaders?: Headers,
): void {
  try {
    const { remaining } = limiter.take(subject, now);
    writeRateLimitHeaders(
      resHeaders,
      DEVICE_ACTION_RATE_LIMIT,
      DEVICE_ACTION_RATE_WINDOW_MS,
      now,
      remaining,
    );
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    writeRateLimitHeaders(
      resHeaders,
      DEVICE_ACTION_RATE_LIMIT,
      DEVICE_ACTION_RATE_WINDOW_MS,
      now,
      0,
      error.retryAfter,
    );
    throw new ORPCError(DEVICE_ERROR_CODES.rateLimited, {
      message: deviceErrors[DEVICE_ERROR_CODES.rateLimited].message,
      data: { code: DEVICE_ACTION_RATE_LIMITED_CODE, retryAfter: error.retryAfter },
    });
  }
}

/** 清空桶（仅测试使用） */
export function resetDeviceActionRateLimit(): void {
  limiter.reset();
}
