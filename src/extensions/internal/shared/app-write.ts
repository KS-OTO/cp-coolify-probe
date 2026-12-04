/**
 * App 写接口公共件（策略域 / 条目域共用）。
 *
 * 三个域（策略、条目、网络策略）的写接口骨架一致：
 * 账号通道 + `master` 校验 → 字段校验 → 幂等键 → 额度 → 频控 → 事务写入。
 * 差别只在错误码集合，因此错误码由调用方按域传入，不在此处硬编码。
 */
import { ORPCError } from "@orpc/server";

import { readDevice } from "@/data/devices";
import type { AppAuthContext } from "@/extensions/internal/rule-data/app-auth";
import { isUuidV7, readIdempotencyKey } from "@/lib/contract/idempotency";
import {
  RateLimitExceeded,
  type SlidingWindowLimiter,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";
import type { Context } from "@/server/context";

/** 带账号通道主体的上下文（`appAuthMiddleware` 注入 `app`） */
export type AppContext = Context & { app?: AppAuthContext };

/** 域错误码集合（由各域注入） */
export interface AppWriteErrorCodes {
  /** 未携带凭证 / 缺 issuer 配置 */
  notAuthenticated: string;
  /** 非主控、跨账号、不存在（不泄露存在性） */
  forbidden: string;
  /** 字段/组合非法 */
  invalidField: string;
  /** 幂等键同键不同体 */
  replay: string;
  /** 频控 */
  rateLimited: string;
}

/** 字段校验失败（422 `EC-55`，`data.field` 供端侧定位） */
export function invalidField(
  code: string,
  field: string,
  reason?: string,
): ORPCError<string, object> {
  return new ORPCError(code, {
    message: reason === undefined ? "字段校验失败" : `字段校验失败（${reason}）`,
    data: reason === undefined ? { field } : { field, reason },
  });
}

/**
 * 频控触发（429 `EC-05`，附节流头与 `Retry-After`）。
 *
 * `data.code` 为域内子码（如 `POLICY_WRITE_RATE_LIMITED`），端侧据此与其它
 * 429 分开倒计时（与设备域 `HEARTBEAT_RATE_LIMITED` 同约定）。
 *
 * @param codes - 域错误码
 * @param error - 触发异常的限流结果
 * @param resHeaders - 响应头（写节流信息）
 * @param subCode - 子码；省略时只回 `retryAfter`
 * @returns 429 错误
 */
export function rateLimited(
  codes: AppWriteErrorCodes,
  error: RateLimitExceeded,
  resHeaders: Headers | undefined,
  subCode?: string,
): ORPCError<string, object> {
  if (resHeaders !== undefined) {
    writeRateLimitHeaders(resHeaders, error.limit, error.windowMs, Date.now(), 0, error.retryAfter);
  }
  return new ORPCError(codes.rateLimited, {
    message: "操作过于频繁，请稍后重试",
    data:
      subCode === undefined
        ? { retryAfter: error.retryAfter }
        : { code: subCode, retryAfter: error.retryAfter },
  });
}

/**
 * 取一次频控配额。
 *
 * @param limiter - 滑动窗口额度
 * @param codes - 域错误码
 * @param subject - 频控主体（账号或设备）
 * @param resHeaders - 响应头（写节流信息）
 * @param subCode - 429 子码（见 {@link rateLimited}）
 */
export function takeRateLimit(
  limiter: SlidingWindowLimiter,
  codes: AppWriteErrorCodes,
  subject: string,
  resHeaders: Headers | undefined,
  subCode?: string,
): void {
  try {
    const { remaining } = limiter.take(subject);
    if (resHeaders !== undefined) {
      writeRateLimitHeaders(resHeaders, limiter.limit, limiter.windowMs, Date.now(), remaining);
    }
  } catch (error) {
    if (error instanceof RateLimitExceeded) {
      throw rateLimited(codes, error, resHeaders, subCode);
    }
    throw error;
  }
}

/** 读取并校验幂等键（缺失或非 UUIDv7 → 422 `EC-55`） */
export function requireIdempotencyKey(codes: AppWriteErrorCodes, headers: Headers): string {
  const key = readIdempotencyKey(headers);
  if (key === null || !isUuidV7(key)) {
    throw invalidField(codes.invalidField, "Idempotency-Key");
  }
  return key;
}

/**
 * 解析账号主体并校验 `master`。
 *
 * 设备绑定登录时 `member` 与子设备一律 403：设备令牌可带 `deviceId`，
 * 但只有 `role=master` 且 `status=active` 才可管理方案与条目。
 *
 * @param context - oRPC 上下文
 * @param codes - 域错误码
 * @returns 账号标识
 */
export async function requireMasterAccount(
  context: AppContext,
  codes: AppWriteErrorCodes,
): Promise<string> {
  const app = context.app;
  if (app === undefined) {
    throw new ORPCError(codes.notAuthenticated, { message: "未携带任何有效凭证" });
  }
  if (app.deviceId !== null) {
    const device = await readDevice(app.deviceId);
    if (device?.status !== "active" || device.role !== "master") {
      throw new ORPCError(codes.forbidden, { message: "仅主控可执行该操作" });
    }
  }

  return app.userId;
}
