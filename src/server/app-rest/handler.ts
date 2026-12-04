/**
 * App REST 处理器组装（Next 挂载点与数据面共用同一份实现）。
 *
 * @remarks
 * 拆出本模块的原因（P3-05）：约束⑦ 要求数据面可旁路部署——数据面进程
 * （`src/server/data-plane/server.ts`）必须与 Next 侧**同一** `OpenAPIHandler`
 * 组合（插件、错误映射、信封、版本闸门一致），否则同一路径两个形态。
 *
 * - 挂载点：`src/app/api/v1/(internal)/[[...rest]]/route.ts`
 * - 数据面：`src/server/data-plane/server.ts`（`Bun.serve`）
 * - 鉴权：procedure 内 app 中间件（Bearer 令牌 + JWKS）
 * - 未匹配路由：`404 EC-902` 统一信封
 * - 缓存：成功响应仅在 handler 未声明 `cache-control` 时兜底 `no-store`（保留
 *   304/ETag）；≥400 一律 `no-store`（P1-5，错误不得被 CDN/端侧缓存）
 */
import { COMMON_ERROR_STATUS_MAP } from "@orpc/client";
import { onError } from "@orpc/server";

import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferenceHandlerPlugin } from "@orpc/openapi/plugins";

import {
  DEVICE_ERROR_STATUS_MAP,
  DIAGNOSTICS_ERROR_STATUS_MAP,
  FEEDBACK_ERROR_STATUS_MAP,
  ENTRY_ERROR_STATUS_MAP,
  NETWORK_ERROR_STATUS_MAP,
  NOTIFICATION_ERROR_STATUS_MAP,
  POLICY_ERROR_STATUS_MAP,
  RULE_DATA_ERROR_STATUS_MAP,
  STATS_ERROR_STATUS_MAP,
  internalAppRouter,
} from "@/extensions/app-rest-router";
import { resolveCaller } from "@/lib/auth/guards";
import {
  applyConditionalNotModified,
  applyContractCachePolicy,
  unmatchedRouteResponse,
} from "@/lib/http/contract-response";
import { resolveClientIp } from "@/lib/net/client-ip";
import { getAppOpenApiSpec } from "@/lib/openapi/spec";
import {
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  resolveRequestId,
  resolveTraceId,
  runWithRequestId,
} from "@/lib/request-context";
import { createAuthPreflightInterceptor } from "@/server/interceptors/auth-preflight";
import { assertApiVersion, gateResponseFor } from "@/server/interceptors/envelope";
import { BUSINESS_ERROR_STATUS_MAP } from "@/server/schemas/common";
import { APP_REST_MAX_BODY_SIZE, createSecurityPlugins } from "@/server/security-plugins";
import { shapeValidationError } from "@/server/validation-error";

import { normalizeErrorEnvelope, oversizedBodyResponse } from "./error-envelope";
import { APP_REST_DOCS_PATH_PREFIX, requiresApiVersion } from "./paths";

/**
 * 文档访问守卫：`/api/v1/docs` 只要求**登录态**（任意角色）。
 *
 * 口径（2026-11-24 裁定，用户反馈）：该面文档服务**外部集成方**，管理员角色不该是
 * 前置条件；因此只要会话有效且账号未被封禁/禁用即放行。与之对照，
 * `/api/rpc/docs`（后台管理面 oRPC 契约）仍要求 `admin`（`src/lib/api-docs/access.ts`）。
 *
 * 导出为测试接缝：单测直驱各分支（登录用户/匿名/banned/实时降权/异常），
 * 不经插件间接驱动。A-24：经 `guards.resolveCaller` 统一解析，
 * role/banned/roleEnabled 取 **DB 实时值**（降权/禁用/删除即时失效）。
 *
 * 审计 §5 #11 决定（不登记 `api-docs/sources/`）：App spec 只经本守卫在
 * `/api/v1/docs` 暴露；登记聚合目录会产生 `ci:contracts` 不覆盖的第 4 份副本并漂移。
 *
 * @param context - handler 初始上下文（headers 由 buildContext 注入）
 * @returns 登录态且未封禁/禁用放行 `true`
 */
export async function allowDocs({ context }: { context: { headers: Headers } }): Promise<boolean> {
  const caller = await resolveCaller(context.headers);
  if (!caller) return false;
  return !caller.banned && caller.roleEnabled;
}

/**
 * 构建 OpenAPIHandler（插件 + 错误状态映射）。
 *
 * @returns 处理器实例
 */
function buildHandler() {
  return new OpenAPIHandler(internalAppRouter, {
    interceptors: [
      createAuthPreflightInterceptor(),
      onError((error) => console.error("[oRPC:app-rest]", error)),
      async (options) => {
        try {
          return await options.next();
        } catch (error) {
          throw shapeValidationError(error);
        }
      },
    ],
    plugins: [
      ...createSecurityPlugins({ maxBodySize: APP_REST_MAX_BODY_SIZE, csrf: true }),
      new OpenAPIReferenceHandlerPlugin({
        // 路径：/api/v1/docs（Scalar UI）与 /api/v1/docs/spec.json（契约）。
        // 契约 path 已含 /api/v1 全路径 → 插件按请求路径全匹配，写绝对路径
        docsPath: APP_REST_DOCS_PATH_PREFIX,
        specPath: `${APP_REST_DOCS_PATH_PREFIX}/spec.json`,
        // 与 /api/rpc/docs 同源：自托管 Scalar，避免境内 jsDelivr 白屏
        providerScriptUrl: "/vendor/scalar-api-reference.js",
        allow: async ({ context }) => allowDocs({ context }),
        // 本地化：UI 框架层中文（内容语言遵循 W17，spec 内联中文）
        providerConfig: { localization: { locale: "zh-CN" } },
        // D2 / D19：独立 router 的单一实现 + 进程级缓存
        spec: () => getAppOpenApiSpec(),
      }),
    ],
    errorStatusMap: {
      ...COMMON_ERROR_STATUS_MAP,
      ...BUSINESS_ERROR_STATUS_MAP,
      ...RULE_DATA_ERROR_STATUS_MAP,
      ...DEVICE_ERROR_STATUS_MAP,
      ...ENTRY_ERROR_STATUS_MAP,
      ...NETWORK_ERROR_STATUS_MAP,
      ...POLICY_ERROR_STATUS_MAP,
      ...STATS_ERROR_STATUS_MAP,
      ...DIAGNOSTICS_ERROR_STATUS_MAP,
      ...FEEDBACK_ERROR_STATUS_MAP,
      ...NOTIFICATION_ERROR_STATUS_MAP,
    },
  });
}

/**
 * 请求上下文（headers / requestId / ip）。
 *
 * A-25：ip 经 `@/lib/net/client-ip` 唯一解析器（TRUSTED_PROXIES 从右向左
 * 剥离、不可信定源 fail-closed → "unknown" 占位）。
 *
 * @param request - 请求
 * @param requestId - 请求 ID
 * @param traceId - 追踪 ID
 * @returns handler 初始上下文
 */
function buildContext(request: Request, requestId: string, traceId: string) {
  return {
    headers: request.headers,
    user: null,
    authType: "none" as const,
    requestId,
    traceId,
    ip: resolveClientIp(request.headers) ?? "unknown",
    signal: request.signal,
  };
}

/**
 * 契约闸门：版本头（C-05）。命中即返回 `400 EC-54` 信封。
 *
 * @param request - 请求
 * @param context - 请求级上下文
 * @returns 闸门响应；无失败时 `null`
 */
function gateRequest(
  request: Request,
  context: { requestId: string; traceId: string },
): Response | null {
  const pathname = new URL(request.url).pathname;
  if (!requiresApiVersion(pathname)) return null;
  try {
    assertApiVersion(request.headers);
    return null;
  } catch (error) {
    return gateResponseFor(error, context);
  }
}

/**
 * 收口缓存头：先按契约兜底，再把 ≥400 一律钉为 `no-store`。
 *
 * `applyContractCachePolicy` 只补「缺失」的头；错误响应绝不允许被 CDN/端侧
 * 缓存（P1-5），即使上游声明了 `public` 也必须覆盖。三条出口（版本闸门 /
 * 体积预拒 / 路由结果）共用本函数，避免新增分支漏掉。
 *
 * @param response - 待返回响应（原地修改 headers）
 * @returns 同一响应对象
 */
function sealCacheHeaders(response: Response): Response {
  applyContractCachePolicy(response);
  if (response.status >= 400) response.headers.set("cache-control", "no-store");
  return response;
}

/** App REST 处理器（统一入口） */
export interface AppRestHandler {
  /**
   * 处理一次请求（版本闸门 → oRPC → 304 改写 → 缓存兜底 → 请求头注入）。
   *
   * @param request - 请求
   * @returns 最终响应
   */
  handle(request: Request): Promise<Response>;
}

/**
 * 创建 App REST 处理器（Next 挂载点与数据面各持一份，行为一致）。
 *
 * @returns 处理器实例
 */
export function createAppRestHandler(): AppRestHandler {
  const handler = buildHandler();

  async function handle(request: Request): Promise<Response> {
    const requestId = resolveRequestId(request.headers);
    const traceId = resolveTraceId(request.headers, requestId);
    return runWithRequestId(
      requestId,
      async () => {
        const gate = gateRequest(request, { requestId, traceId });
        if (gate) {
          gate.headers.set(REQUEST_ID_HEADER, requestId);
          gate.headers.set(TRACE_ID_HEADER, traceId);
          return sealCacheHeaders(gate);
        }
        // 声明长度即超限：读体前拒绝，避免运行时吞成空体 413/503
        const oversized = oversizedBodyResponse(
          request,
          { requestId, traceId },
          APP_REST_MAX_BODY_SIZE,
        );
        if (oversized) {
          oversized.headers.set(REQUEST_ID_HEADER, requestId);
          oversized.headers.set(TRACE_ID_HEADER, traceId);
          return sealCacheHeaders(oversized);
        }
        // 契约 path 已含 /api/v1 全路径（D-4），不再传 prefix 剥离
        const { response } = await handler.handle(request, {
          context: buildContext(request, requestId, traceId),
        });
        // D1：≥400 一律归一为 7 字段契约信封（成功响应透传）
        const normalized = await normalizeErrorEnvelope(
          response ?? unmatchedRouteResponse({ requestId, traceId }),
          { requestId, traceId },
        );
        const finalResponse = applyConditionalNotModified(normalized);
        finalResponse.headers.set(REQUEST_ID_HEADER, requestId);
        finalResponse.headers.set(TRACE_ID_HEADER, traceId);
        return sealCacheHeaders(finalResponse);
      },
      traceId,
    );
  }

  return { handle };
}
