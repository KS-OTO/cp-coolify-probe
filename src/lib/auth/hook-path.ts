/**
 * databaseHook / hooks.before 端点路径解析（guard 域共享，无环依赖叶子模块）。
 *
 * better-auth 1.7.14 的 databaseHooks 上下文 = AuthEndpointContext
 * （Partial<InputContext & EndpointContext>，含 path/request；FACTS：
 * @better-auth/core/context/endpoint-context.d.mts）。`path` 为端点定义路径
 * （不含 basePath），HTTP 通道与 auth.api 直调均可见。
 */

import { recordOf } from "@/db/rows";

/**
 * 读取 better-auth hook 上下文的对象视图。
 *
 * @param context - hook 上下文（未知形状）
 * @returns 纯对象上下文；非对象返回 null
 */
export function readHookContext(context: unknown): Record<string, unknown> | null {
  return recordOf(context);
}

/**
 * 读取 hook 上下文中的 Request。
 *
 * @param context - hook 上下文（未知形状）
 * @returns Request 实例；缺失或非 Request 返回 null
 */
export function readHookRequest(context: unknown): Request | null {
  const request = readHookContext(context)?.request;
  return request instanceof Request ? request : null;
}

/**
 * 解析端点路径：`context.path` 优先，缺失回退 `request.url` 的 pathname。
 *
 * @param context - hook 上下文（未知形状，内部窄化）
 * @returns 端点 path（如 "/magic-link/verify"）；无法判定时 null
 */
export function readHookPath(context: unknown): string | null {
  const ctx = readHookContext(context);
  if (typeof ctx?.path === "string" && ctx.path.length > 0) return ctx.path;
  const request = recordOf(ctx?.request);
  const url = typeof request?.url === "string" ? request.url : null;
  if (!url) return null;
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}
