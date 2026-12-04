/**
 * oRPC 服务端客户端（W13-a / 行动方案 B1 双轨收敛基座）。
 *
 * 用户故事：作为 Server Action 开发者，我希望以类型安全直调方式复用 oRPC
 * procedures 的完整业务逻辑（鉴权/审计/校验单源），以便 UI 面与 REST 面永不漂移。
 *
 * @remarks
 * - 官方 Server-Side Clients 模式（createRouterClient）：同进程直调，零 HTTP
 *   自调（oRPC "Optimize SSR" 配方结论：服务端自调 API 属反模式）。
 * - context 以**函数**提供（官方 per-request context 指引）：客户端进程级单例，
 *   每次调用重新解析请求头（headers()）与请求标识——跨请求不串上下文。
 * - ip 解析与 route.ts 的 buildContext 同口径（唯一实现 `@/lib/net/client-ip`：
 *   TRUSTED_PROXIES 从右向左剥离，不可信定源 → "unknown"），保证 API 通道与
 *   Action 通道的审计/限流键一致且不可被伪造左值换桶（A-25）。
 * - `import "server-only"`：本模块仅允许被 src/actions/**（服务端）导入，显式
 *   声明可防止未来误入客户端 bundle。官方 Next.js SSR 配方中对 orpc.server.ts
 *   的 server-only 警告针对"条件导入共享客户端"模式——本项目不使用该模式
 *   （client.ts 面向浏览器、本模块面向 actions，二者独立），故此处安全。
 * - 迁移期鉴权语义：authMiddleware 接管会话/API Key 解析，actions 侧
 *   requireAdmin 等守卫在薄壳化后退役（W13-c）。
 */
import "server-only";
import { headers } from "next/headers";

import { createRouterClient, onError } from "@orpc/server";

import { resolveClientIp } from "@/lib/net/client-ip";
import { resolveRequestId, resolveTraceId } from "@/lib/request-context";
import type { Context } from "@/server/context";
import { router } from "@/server/router";

/**
 * 构建每次调用的请求级上下文。
 *
 * A-25：ip 经 `@/lib/net/client-ip` 唯一解析器（与 route.ts buildContext 同
 * 口径：TRUSTED_PROXIES 从右向左剥离，不可信定源 fail-closed → "unknown"
 * 占位），审计/限流键不再受「伪造 XFF 左值」影响。
 *
 * @returns oRPC Context（headers / user 占位 / authType / requestId / ip）
 */
export async function buildActionContext(): Promise<Context> {
  const requestHeaders = await headers();
  const requestId = resolveRequestId(requestHeaders);
  return {
    headers: requestHeaders,
    // user 由 authMiddleware 解析后注入（此处仅占位，与 route.ts buildContext 同构）
    user: null,
    authType: "none",
    requestId,
    traceId: resolveTraceId(requestHeaders, requestId),
    ip: resolveClientIp(requestHeaders) ?? "unknown",
  };
}

/**
 * 服务端 oRPC 客户端（进程级单例）。
 *
 * 调用约定：`serverClient.users.list({ page: 1 })`——路径与输入经运行时
 * Proxy 解析，返回 Promise<output>；错误抛 ORPCError（typesafe errors
 * 与 contract .errors() 对齐），由 Action 薄壳捕获映射为 ActionResult。
 */
export const serverClient = createRouterClient(router, {
  context: buildActionContext,
  // D7：Action 直调与 HTTP 通道共享结构化错误日志；requestId 由 context 解析，
  // 该拦截器只做观测，不改变错误语义（ORPCError 原样上抛给薄壳映射）。
  interceptors: [
    onError((error) => {
      console.error("[oRPC:action]", error);
    }),
  ],
});

/** 服务端客户端类型（供 Action 薄壳与测试复用） */
