/**
 * 设备通道中间件（Bearer `dst_…` 不透明令牌，C-39/C-40）。
 *
 * 账号通道复用 rule-data 的 `appAuthMiddleware`（better-auth JWT 直验）；
 * 本中间件只服务设备令牌端点（轮换、心跳等）。
 *
 * @remarks 令牌不可用时由 `DeviceTokenService.explain` 解释原因，再按 APP 契约分流：
 * `suspended` → 401 `EC-04` + `data.hint=deviceState`（02 册 §3.8/AP-29）；
 * `removed` → 404 `EC-30`（与不存在同响应，C-15）；`expired` → 401 + `hint=device_expired`（C-40）；
 * 其余（未签发、轮换后旧值）→ 401 `EC-04` 无 hint。任何情况都不降级匿名。
 */
import { ORPCError, os } from "@orpc/server";

import { DEVICE_TOKEN_PREFIX, type DevicePrincipal } from "@/server/auth/device-token";
import type { Context } from "@/server/context";

import type { AppAuthContext } from "../rule-data/app-auth";
import { extractBearerToken } from "../rule-data/app-auth";
import { resolveAppAuth } from "../rule-data/middleware";
import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";
import { getDevicesRuntime } from "./runtime";

const base = os.$context<Context>();

/** 设备通道注入的上下文 */
export interface DeviceAuthOutContext {
  /** 校验通过的设备主体 */
  device: DevicePrincipal;
}

/** 401 的可选端侧分流提示（`deviceState` / `device_expired`） */
type UnauthorizedData = { hint: string } | undefined;

/**
 * 构造 401 `EC-04`（可带端侧分流提示）。
 *
 * @param hint - 端侧分流提示（`deviceState` / `device_expired`）
 * @returns oRPC 错误
 */
function unauthorized(hint?: string): ORPCError<string, UnauthorizedData> {
  const message = deviceErrors[DEVICE_ERROR_CODES.unauthorized].message;
  return hint === undefined
    ? new ORPCError(DEVICE_ERROR_CODES.unauthorized, { message })
    : new ORPCError(DEVICE_ERROR_CODES.unauthorized, { message, data: { hint } });
}

/**
 * 按失效原因构造对应契约错误。
 *
 * @param token - 端侧明文令牌
 * @returns 待抛出的 oRPC 错误
 */
async function failureFor(token: string): Promise<ORPCError<string, UnauthorizedData>> {
  const runtime = await getDevicesRuntime();
  const failure = await runtime.tokenService.explain(token);
  if (failure.status === "revoked" && failure.reason === "removed") {
    return new ORPCError(DEVICE_ERROR_CODES.notFound, {
      message: deviceErrors[DEVICE_ERROR_CODES.notFound].message,
    });
  }
  if (failure.status === "revoked" && failure.reason === "suspended") {
    return unauthorized("deviceState");
  }
  if (failure.status === "expired") return unauthorized("device_expired");
  return unauthorized();
}

/**
 * 设备令牌校验：缺失/无效/过期/吊销一律拒绝（不降级匿名）。
 *
 * @param headers - 请求头
 * @returns 设备主体
 */
export async function resolveDevicePrincipal(headers: Headers): Promise<DevicePrincipal> {
  const token = extractBearerToken(headers.get("authorization"));
  if (token === null) throw unauthorized();
  const runtime = await getDevicesRuntime();
  const principal = await runtime.tokenService.verify(token);
  if (principal === null) throw await failureFor(token);
  if (principal.accountId !== null) {
    const { isAccountBlocked } = await import("@/data/account-status");
    if (await isAccountBlocked(principal.accountId)) throw unauthorized("account_blocked");
  }
  return principal;
}

/** 设备通道：仅设备令牌 */
export const deviceAuthMiddleware = base.middleware<DeviceAuthOutContext, unknown>(
  async ({ context, next }) => {
    const device = await resolveDevicePrincipal(context.headers);
    return next({ context: { device } });
  },
);

/** 双通道注入上下文（恰好一路非空） */
export interface EitherAuthOutContext {
  /** 设备主体（设备令牌通道） */
  device: DevicePrincipal | null;
  /** 账号主体（better-auth JWT 通道） */
  app: AppAuthContext | null;
}

/**
 * 双通道鉴权：按令牌**前缀**确定性分派（不做「失败再降级」）。
 *
 * `dst_…` → 设备通道（API-61 子设备 `resume`/`leave`）；
 * 其余 → 账号通道（API-61 主控动作）。两条通道各自失败语义独立，
 * 绝不互相回退——避免「账号令牌失效后设备通道兜底」这类越权降级。
 */
export const deviceOrAccountAuthMiddleware = base.middleware<EitherAuthOutContext, unknown>(
  async ({ context, next }) => {
    const token = extractBearerToken(context.headers.get("authorization"));
    if (token?.startsWith(DEVICE_TOKEN_PREFIX)) {
      return next({
        context: { device: await resolveDevicePrincipal(context.headers), app: null },
      });
    }
    return next({ context: { device: null, app: await resolveAppAuth(context) } });
  },
);
