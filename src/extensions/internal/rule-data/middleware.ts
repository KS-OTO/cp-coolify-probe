/**
 * App 鉴权中间件（路线 A：Bearer better-auth JWT + JWKS，issue #110 §2.6）。
 *
 * 注入 `context.app`（AppAuthContext）；失败抛 UNAUTHORIZED / FORBIDDEN_BANNED。
 * 身份不进模板 Context 类型——App 域语义自包含（路线 B 仅改本文件 + adapter）。
 */
import { ORPCError, os } from "@orpc/server";

import type { Context } from "@/server/context";
import { checkRateLimit } from "@/server/middlewares/rate-limit";

import {
  AppAuthError,
  authenticateAppRequest,
  createDefaultAppAuthDeps,
  extractBearerToken,
  type AppAuthContext,
} from "./app-auth";

/** 基础过程构造器（与模板根路由同 Context 形状） */
const base = os.$context<Context>();

/** 中间件注入后的上下文扩展 */
export interface AppAuthOutContext {
  app: AppAuthContext;
}

/**
 * 账号通道校验（供单通道端点与双通道端点复用）。
 *
 * @param context - 请求上下文
 * @returns App 主体
 */
export async function resolveAppAuth(context: Context): Promise<AppAuthContext> {
  const deps = createDefaultAppAuthDeps();
  let auth: AppAuthContext;
  try {
    auth = await authenticateAppRequest({
      bearerToken: extractBearerToken(context.headers.get("authorization")),
      deviceId: context.headers.get("x-device-id"),
      verifyJwt: deps.verifyJwt,
      issuer: deps.issuer,
      audience: deps.audience,
      findUserById: deps.findUserById,
      isRevoked: deps.isRevoked,
      touchLastAuth: deps.touchLastAuth,
      clientIp: context.ip,
      userAgent: context.headers.get("user-agent"),
      requestId: context.requestId,
    });
  } catch (error) {
    if (error instanceof AppAuthError) {
      throw new ORPCError(error.code, { message: error.message });
    }
    throw error;
  }
  await checkRateLimit(auth.userId, context.ip, context.resHeaders);
  return auth;
}

export const appAuthMiddleware = base.middleware<AppAuthOutContext, unknown>(
  async ({ context, next }) => {
    const app = await resolveAppAuth(context);
    return next({ context: { app } });
  },
);
