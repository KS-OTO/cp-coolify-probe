/**
 * 独立认证服务入口（ADR-0003 D2/D3）。
 *
 * 只承载 `/api/auth/*`；其余路径一律 404，避免认证 Deployment 变成第二个
 * 全量 API 入口。Web/API 侧由入口网关把 `/api/auth/*` 路由到本服务。
 *
 * 运行：`bun run auth:server`（`AUTH_PORT`，默认 3100）。
 */
import "server-only";
import { getAuth } from "@/lib/auth";
import { withNoStore } from "@/lib/http/json-response";

/** 认证服务默认端口 */
export const AUTH_DEFAULT_PORT = 3100;

/** 探活路径 */
export const AUTH_HEALTH_PATH = "/healthz";

/** 认证 handler（便于测试注入） */
export type AuthHandler = (request: Request) => Promise<Response>;

/**
 * 默认 handler：每次请求解析实例（管理端改 captcha 后即时生效）。
 *
 * @returns better-auth handler
 */
async function defaultHandler(): Promise<AuthHandler> {
  const auth = await getAuth();
  return (request) => auth.handler(request);
}

/**
 * 构造认证服务 fetch（不绑端口，便于单测）。
 *
 * @param resolveHandler - handler 解析器（测试注入）
 * @returns `Bun.serve` 兼容 fetch
 */
export function createAuthFetch(
  resolveHandler: () => Promise<AuthHandler> = defaultHandler,
): (request: Request) => Promise<Response> {
  return async function authFetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === AUTH_HEALTH_PATH) {
      return new Response(
        JSON.stringify({ status: "ok", service: "auth", uptime: Math.round(process.uptime()) }),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        },
      );
    }
    if (!pathname.startsWith("/api/auth/")) {
      return new Response(JSON.stringify({ error: "NOT_FOUND" }), {
        status: 404,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    }
    const handler = await resolveHandler();
    return withNoStore(await handler(request));
  };
}

/**
 * 启动认证监听器。
 *
 * @param options - 端口/主机覆盖
 * @returns Bun 服务器句柄
 */
export function startAuthServer(options: { port?: number; hostname?: string } = {}) {
  const port = options.port ?? Number(process.env.AUTH_PORT ?? AUTH_DEFAULT_PORT);
  const server = Bun.serve({
    port,
    hostname: options.hostname ?? "0.0.0.0",
    fetch: createAuthFetch(),
  });
  console.info(`[auth] listening on http://${server.hostname}:${server.port}`);
  return server;
}

if (import.meta.main) {
  startAuthServer();
}
