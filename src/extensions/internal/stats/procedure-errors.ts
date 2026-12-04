import { ORPCError } from "@orpc/server";

import { RateLimitExceeded } from "@/lib/contract/rate-limit";

import { STATS_ERROR_CODES, statsErrors } from "./contracts";

/** 限流触发器（`createSlidingWindowLimiter` 返回值）。 */
export interface StatsRateLimit {
  take(ownerKey: string): void;
}

/** 限流：写 `Retry-After` 并抛 `EC-*` 429。 */
export function guardStatsRate(
  limit: StatsRateLimit,
  ownerKey: string,
  resHeaders: Headers | undefined,
  dataCode: string,
): void {
  try {
    limit.take(ownerKey);
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    resHeaders?.set("retry-after", String(error.retryAfter));
    throw new ORPCError(STATS_ERROR_CODES.rateLimited, {
      message: statsErrors[STATS_ERROR_CODES.rateLimited].message,
      data: { code: dataCode, retryAfter: error.retryAfter },
    });
  }
}

/** 422 `EC-55`（参数非法）。 */
export function statsParamInvalid(field: string, reason: string): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.paramInvalid, {
    message: statsErrors[STATS_ERROR_CODES.paramInvalid].message,
    data: { field, reason },
  });
}
