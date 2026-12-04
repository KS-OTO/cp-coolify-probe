/**
 * 设备清单限流（APP `02_设备与邀请.md` API-60 §1.9：30 次/分钟/账号）。
 *
 * 与心跳/同意限流同口径：单进程内存滑窗（`lib/contract/rate-limit.ts`），
 * 失败码 `RATE_LIMITED`（HTTP 429，目录 EC-05），`data.code = DEVICE_LIST_RATE_LIMITED`
 * 供端侧区分；`Retry-After`/`RateLimit-*` 写响应头（插件缺失时安全跳过）。
 *
 * 分桶维度由调用方给定：账号通道 `acc:<userId>`（与本地账号 1:1，免额外查表），
 * 设备令牌通道 `dev:<deviceId>`；因此子设备与同账号其它设备互不挤占
 * （APP §1.9「子设备按设备维度独立计数」）。
 */
import { ORPCError } from "@orpc/server";

import {
  createSlidingWindowLimiter,
  RateLimitExceeded,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/** 每分钟允许的清单请求数（APP API-60 §1.9） */
export const DEVICE_LIST_RATE_LIMIT = 30;
/** 限流窗口（毫秒） */
export const DEVICE_LIST_RATE_WINDOW_MS = 60_000;
/** 稳定子错误码（客户端据此区分清单限流） */
export const DEVICE_LIST_RATE_LIMITED_CODE = "DEVICE_LIST_RATE_LIMITED";

const limiter = createSlidingWindowLimiter({
  limit: DEVICE_LIST_RATE_LIMIT,
  windowMs: DEVICE_LIST_RATE_WINDOW_MS,
});

/**
 * 清单限流判定（滑动窗口，超出额度抛 429）。
 *
 * @param subject - 分桶主体（`acc:<userId>` / `dev:<deviceId>`）
 * @param now - 当前时间（测试注入）
 * @param resHeaders - 响应头（写标准 RateLimit-* 与 Retry-After）
 * @throws {@link ORPCError} `RATE_LIMITED`：超过 30 次/分钟
 */
export function assertDeviceListRateLimit(
  subject: string,
  now = Date.now(),
  resHeaders?: Headers,
): void {
  try {
    const { remaining } = limiter.take(subject, now);
    writeRateLimitHeaders(
      resHeaders,
      DEVICE_LIST_RATE_LIMIT,
      DEVICE_LIST_RATE_WINDOW_MS,
      now,
      remaining,
    );
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    writeRateLimitHeaders(
      resHeaders,
      DEVICE_LIST_RATE_LIMIT,
      DEVICE_LIST_RATE_WINDOW_MS,
      now,
      0,
      error.retryAfter,
    );
    throw new ORPCError(DEVICE_ERROR_CODES.rateLimited, {
      message: deviceErrors[DEVICE_ERROR_CODES.rateLimited].message,
      data: { code: DEVICE_LIST_RATE_LIMITED_CODE, retryAfter: error.retryAfter },
    });
  }
}

/** 清空桶（仅测试使用：跨用例共享进程内状态） */
export function resetDeviceListRateLimit(): void {
  limiter.reset();
}
