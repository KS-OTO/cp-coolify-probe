import { applyContractCachePolicy, unmatchedRouteResponse } from "@/lib/http/contract-response";
import {
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  resolveRequestId,
  resolveTraceId,
} from "@/lib/request-context";
/**
 * 数据面独立监听器（约束⑦：控制面/管理面与数据面可旁路部署）。
 *
 * @remarks
 * 与 Next 侧共用 `@/server/app-rest/handler` 的同一 `OpenAPIHandler`（插件、
 * 错误映射、信封、版本闸门完全一致），只承载**已迁出**的路径白名单，
 * 其余一律 `404 EC-902`——避免数据面变成第二个全量 API 入口。
 *
 * 当前承载：`GET /healthz`（探活）+ `POST /api/v1/devices/self/heartbeat`
 * （心跳；`DATA_PLANE_TAKEOVER=heartbeat` 时 Next 侧对同路径回 404）。
 *
 * 运行：`bun run data-plane`（`PORT` 默认 3001，`DATA_PLANE_PORT` 优先）。
 *
 * 必须带 `--conditions=react-server`（已写入 npm script）：`@/lib/auth/guards`
 * 等模块顶层 `import "server-only"`，无该条件时 Bun 解析到 client 桩并抛
 * 「cannot be imported from a Client Component」。Dockerfile 打包同样带该条件。
 */
import { type AppRestHandler, createAppRestHandler } from "@/server/app-rest/handler";
import { DATA_PLANE_OWNED_PATHS } from "@/server/app-rest/paths";

/** 数据面默认端口（Next 侧 3000 之外） */
export const DATA_PLANE_DEFAULT_PORT = 3001;

/** 探活路径（与容器 HEALTHCHECK 一致） */
export const DATA_PLANE_HEALTH_PATH = "/healthz";

/**
 * 探活响应（无认证、无缓存、不含敏感信息）。
 *
 * @param method - HTTP 方法
 * @returns 200 响应（HEAD 回空体）
 */
function healthResponse(method: string): Response {
  const body = {
    status: "ok" as const,
    service: "data-plane",
    uptime: Math.round(process.uptime()),
  };
  return new Response(method === "HEAD" ? null : JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/**
 * 创建数据面 `fetch`（可直接单测，不绑端口）。
 *
 * @param handler - App REST 处理器（测试注入替身）
 * @returns `Bun.serve` 兼容的 fetch 函数
 */
export function createDataPlaneFetch(
  handler: AppRestHandler = createAppRestHandler(),
): (request: Request) => Promise<Response> {
  return async function dataPlaneFetch(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;

    if (pathname === DATA_PLANE_HEALTH_PATH) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, {
          status: 405,
          headers: { allow: "GET, HEAD", "cache-control": "no-store" },
        });
      }
      return healthResponse(request.method);
    }

    if (DATA_PLANE_OWNED_PATHS.includes(pathname)) {
      return handler.handle(request);
    }

    const requestId = resolveRequestId(request.headers);
    const traceId = resolveTraceId(request.headers, requestId);
    const notFound = unmatchedRouteResponse({ requestId, traceId });
    notFound.headers.set(REQUEST_ID_HEADER, requestId);
    notFound.headers.set(TRACE_ID_HEADER, traceId);
    applyContractCachePolicy(notFound);
    return notFound;
  };
}

/**
 * 启动数据面监听器。
 *
 * @param options - 端口/主机覆盖（默认读取 `DATA_PLANE_PORT`/`PORT`）
 * @returns Bun 服务器句柄
 */
export function startDataPlane(options: { port?: number; hostname?: string } = {}) {
  const port =
    options.port ??
    Number(process.env.DATA_PLANE_PORT ?? process.env.PORT ?? DATA_PLANE_DEFAULT_PORT);
  const server = Bun.serve({
    port,
    hostname: options.hostname ?? "0.0.0.0",
    fetch: createDataPlaneFetch(),
  });
  console.info(`[data-plane] listening on http://${server.hostname}:${server.port}`);
  return server;
}

if (import.meta.main) {
  startDataPlane();
}
