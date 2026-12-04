/**
 * App REST 挂载点的契约收口：统一 404 信封与缓存策略。
 *
 * 背景（`docs/audit/review-test.md` B-2/B-5、`docs/deploy/edgeone-cache.md` R-3）：
 * - 旧实现对**所有**响应强制 `cache-control: no-store`，连 handler 已声明的
 *   `public, max-age=60` 与 `ETag` 也被抹掉 —— 未匹配路由还返回裸
 *   `{"error":"NOT_FOUND"}`，与统一信封冲突。
 * - EdgeOne 对 `/api/v1/*` 一律不缓存，源站仍须**默认**声明不可缓存（纵深），
 *   但**不得覆盖** handler 显式声明的缓存语义，否则 304 路径永远打不通。
 *
 * @remarks 零外部依赖（除契约模块），可直接 `bun test`。
 */

import {
  envelopeResponse,
  errorStatus,
  failEnvelope,
  resolveCatalogEntry,
  type EnvelopeContext,
} from "@/lib/contract/envelope";
import { lookupReturnableError } from "@/lib/contract/errors";
import { traceIdFromRequestId as deriveTraceId } from "@/lib/request-context";

/** 未匹配路由的机器码（组织级 900~999 段，见 `errors.yaml` EC-902） */
export const ROUTE_NOT_FOUND_CODE = "EC-902";

/**
 * 条件请求标记头：procedure 置 `1` 表示已命中 `If-None-Match`，
 * 挂载点拦截器据此把响应改写为 `304` 空体（C-24）。
 */
export const CONDITIONAL_NOT_MODIFIED_HEADER = "x-conditional-not-modified";

/**
 * 按契约决定缓存头：只在 handler **未声明** `cache-control` 时补 `no-store`。
 *
 * 补 `no-store` 时同时追加 `Vary: Cookie`（动态 API 随会话变化）；handler 自己
 * 声明了缓存策略（如 bootstrap 的 `public, max-age=60`）则原样保留且不追加
 * `Vary: Cookie` —— 公共产物不应因 Cookie 分叉缓存键。
 *
 * @param response - handler 返回的响应（原地修改 headers）
 * @returns 同一响应对象
 */
export function applyContractCachePolicy(response: Response): Response {
  if (response.headers.has("cache-control")) return response;
  response.headers.set("cache-control", "no-store");
  const vary = response.headers.get("vary") ?? "";
  const hasCookie = vary.split(",").some((token) => token.trim().toLowerCase() === "cookie");
  if (!hasCookie) response.headers.append("vary", "Cookie");
  return response;
}

/**
 * 条件请求改写：procedure 置 {@link CONDITIONAL_NOT_MODIFIED_HEADER} 时，
 * 把已构建的 `200` 响应改写为 `304` 空体（C-24：`ETag`/
 * `X-Policy-Revision` 保留，`policyRevision` 不变）。
 *
 * @param response - handler 产出的响应
 * @returns 304 空体响应；未打标记时原样返回
 */
export function applyConditionalNotModified(response: Response): Response {
  if (response.headers.get(CONDITIONAL_NOT_MODIFIED_HEADER) !== "1") return response;
  const headers = new Headers(response.headers);
  headers.delete(CONDITIONAL_NOT_MODIFIED_HEADER);
  headers.delete("content-length");
  headers.delete("content-type");
  return new Response(null, { status: 304, headers });
}

/**
 * 未匹配路由的统一错误响应（`404 EC-902`）。
 *
 * @param context - 请求级上下文（`requestId` 裸 UUIDv7、信封 body 带 `req_` 前缀）
 * @returns 统一信封响应
 */
export function unmatchedRouteResponse(context: EnvelopeContext): Response {
  const entry = resolveCatalogEntry(ROUTE_NOT_FOUND_CODE, lookupReturnableError);
  const envelope = failEnvelope(entry, context);
  return envelopeResponse(envelope, errorStatus(entry), {
    "x-request-id": context.requestId,
  });
}

/**
 * 由请求 ID 派生 32 hex 的 `traceId`（无独立链路追踪时的确定性回退）。
 *
 * @param requestId - UUIDv7 形式的请求 ID
 * @returns 32 位小写 hex
 */
export { deriveTraceId as traceIdFromRequestId };
