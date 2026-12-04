/**
 * App REST API 挂载点（issue #110：/api/v1/**，内部层 (internal) route group）。
 *
 * 处理器组合已抽到 `@/server/app-rest/handler`（P3-05：数据面与 Next 侧共用
 * 同一 `OpenAPIHandler`）；本文件只保留 Next 适配与约束⑦「已迁出路径 404」。
 *
 * - 未匹配路由：`404 EC-902` 统一信封（不得回裸 `{"error":"NOT_FOUND"}`）
 * - 已由数据面承担的路径（`DATA_PLANE_TAKEOVER=heartbeat`）→ 本侧 404，
 *   避免同路径双写（开发/测试默认不设置 → 全量由 Next 服务）
 * - 导出面：整组被排除（占位替换后开源仓库不存在 /api/v1/**）
 */
import type { NextRequest } from "next/server";

import { applyContractCachePolicy, unmatchedRouteResponse } from "@/lib/http/contract-response";
import {
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  resolveRequestId,
  resolveTraceId,
} from "@/lib/request-context";
import { allowDocs, createAppRestHandler } from "@/server/app-rest/handler";
import { APP_REST_ALLOWED_METHODS, isDataPlaneOwned } from "@/server/app-rest/paths";

/** 强制动态执行（鉴权/限流/审计不可预渲染） */
export const dynamic = "force-dynamic";

/** 文档守卫（测试接缝；实现见 `@/server/app-rest/handler`） */
export { allowDocs };

/** 数据面与 Next 共用的处理器实例（进程级单例，spec 缓存随之复用） */
const appRest = createAppRestHandler();

async function handle(request: NextRequest): Promise<Response> {
  if (isDataPlaneOwned(new URL(request.url).pathname)) {
    const requestId = resolveRequestId(request.headers);
    const traceId = resolveTraceId(request.headers, requestId);
    const moved = unmatchedRouteResponse({ requestId, traceId });
    moved.headers.set(REQUEST_ID_HEADER, requestId);
    moved.headers.set(TRACE_ID_HEADER, traceId);
    applyContractCachePolicy(moved);
    return moved;
  }
  return appRest.handle(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;

/** OPTIONS：显式方法发现（D13）。 */
export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: { allow: APP_REST_ALLOWED_METHODS, "cache-control": "no-store" },
  });
}
