import type { NextRequest } from "next/server";

import { COMMON_ERROR_STATUS_MAP } from "@orpc/client";
import { onError } from "@orpc/server";

import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferenceHandlerPlugin } from "@orpc/openapi/plugins";
import { RPCHandler } from "@orpc/server/fetch";

import { RULE_DATA_ERROR_STATUS_MAP } from "@/extensions/app-rest-router";
import { buildDocsSources, loadExternalApiDocSources } from "@/lib/api-docs/external-sources";
import { resolveCaller } from "@/lib/auth/guards";
import { withNoStore } from "@/lib/http/json-response";
import { resolveClientIp } from "@/lib/net/client-ip";
import { getOpenApiSpec } from "@/lib/openapi/spec";
import { buildSpecBase } from "@/lib/openapi/spec-base";
import {
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  resolveRequestId,
  resolveTraceId,
  runWithRequestId,
} from "@/lib/request-context";
import type { Context } from "@/server/context";
import { createAuthPreflightInterceptor } from "@/server/interceptors/auth-preflight";
import { router } from "@/server/router";
import { BUSINESS_ERROR_STATUS_MAP } from "@/server/schemas/common";
import { createSecurityPlugins } from "@/server/security-plugins";
import { shapeValidationError } from "@/server/validation-error";

/**
 * oRPC HTTP 入口（Route Handler）。
 *
 * 路由：捕获 /api/rpc/** 下任意子路径。
 * 双通道（契约 §7.2 / §8）：
 * - **RPC 通道**（RPCHandler）：procedure 树路径（如 /api/rpc/users/list），供内部 client.ts 使用
 * - **OpenAPI 通道**（OpenAPIHandler）：契约 REST 路径（如 /api/rpc/users、/api/rpc/users/{id}），
 *   对外 API 面（与 /openapi.json 文档一致）
 * 先 RPC 后 OpenAPI：两通道路径互不重叠，health 等契约路径在 OpenAPI 通道命中。
 *
 * 项目规则：@orpc/server/fetch / @orpc/openapi/fetch 仅允许在 route.ts 入口挂载。
 * 安全插件集合见 @/server/security-plugins（W6/W7/W8 单一来源）。
 */

const rpcHandler = new RPCHandler<Context>(router, {
  interceptors: [
    // P1-10：授权前置——无凭证时在 schema 校验之前返回 401，避免未登录探字段。
    createAuthPreflightInterceptor(),
    onError((error) => console.error("[oRPC:rpc]", error)),
    // D8：输入/输出校验错误统一整形，issues 仅落日志，不进入响应。
    async (options) => {
      try {
        return await options.next();
      } catch (error) {
        throw shapeValidationError(error);
      }
    },
  ],
  // 与 OpenAPI 通道同源：RPC 通道也必须把项目业务码映射为真实 HTTP 状态
  // （否则 RATE_LIMITED 被降级为 400，客户端 RetryAfterLinkPlugin 永不触发）。
  errorStatusMap: {
    ...COMMON_ERROR_STATUS_MAP,
    ...BUSINESS_ERROR_STATUS_MAP,
    ...RULE_DATA_ERROR_STATUS_MAP,
  },
  // RPC 通道只接受写方法（POST/PUT/PATCH/DELETE）：GET/HEAD 交由 OpenAPI
  // 通道处理，既保留 REST 直读 JSON，也避免 RPC GET 把 Lax Cookie 暴露给
  // 跨站顶层导航（GET-CSRF 面）。HEAD 由 OpenAPI 的 HeadMethodHandlerPlugin
  // 回退到对应 GET 契约。
  plugins: createSecurityPlugins(),
});
/**
 * 文档访问守卫：仅管理员会话放行（与原 /api-docs resolveApiDocsAccess 同语义——
 * 匿名/非管理员一律拒绝，防契约公网泄露，issue #9 红线延续）。
 *
 * A-24：经 `guards.resolveCaller` 统一解析（session cookie 或 Bearer 会话令牌），
 * 角色/banned/roleEnabled 取 **DB 实时值**（非会话快照）——降权/禁用/删除的
 * 管理员即时失去文档面访问（裁决 §9.1-3 零窗口）。
 *
 * @param context - handler 初始上下文（headers 由 buildContext 注入）
 * @returns 管理员会话放行 `true`
 */
async function allowDocs({ context }: { context: Context }): Promise<boolean> {
  const caller = await resolveCaller(context.headers);
  if (!caller) return false;
  return caller.role === "admin" && !caller.banned && caller.roleEnabled;
}
/**
 * 文档站「文档域」清单（多项目聚合，见 docs/API文档聚合接入规范.md）。
 *
 * 本项目 = 管理面契约 `/api/rpc/docs/spec.json`；其它项目 = `api-docs/sources/<slug>.json`
 * （PR 投递入库），经同域端点 `/api/rpc/docs/sources/<slug>` 暴露。
 *
 * 模块级求值：清单只在进程启动时读一次（dev 由 loader 自身跳过缓存）。
 */
const docsSources = buildDocsSources(buildSpecBase().info.title, loadExternalApiDocSources());

const openapiHandler = new OpenAPIHandler<Context>(router, {
  interceptors: [
    createAuthPreflightInterceptor(),
    onError((error) => console.error("[oRPC:openapi]", error)),
    async (options) => {
      try {
        return await options.next();
      } catch (error) {
        throw shapeValidationError(error);
      }
    },
  ],
  plugins: [
    ...createSecurityPlugins({ csrf: true }),
    new OpenAPIReferenceHandlerPlugin({
      // 路径：/api/rpc/docs（UI）与 /api/rpc/docs/spec.json（契约）——
      // 位于 proxy matcher 排除段内（issue #74 约束 /api 与 api-doc* 的裁定不冲突）
      docsPath: "/docs",
      // 自托管 Scalar（jsDelivr 境内不可达会白屏；prebuild 复制 standalone.js）
      providerScriptUrl: "/vendor/scalar-api-reference.js",
      specPath: "/docs/spec.json",
      // 管理员守卫：语义与原 resolveApiDocsAccess 一致（仅 admin 放行）
      allow: async ({ context }) => allowDocs({ context }),
      // 本地化：UI 框架层中文（内容语言由 spec 双语约定承载——W17）；
      // 多文档：`sources` 触发 Scalar 的文档切换器，`content: null` 压掉插件
      // 默认注入的单文档 spec（否则切换器不出现，永远只渲染管理面一份）。
      providerConfig: docsSources
        ? { localization: { locale: "zh-CN" }, sources: docsSources, content: null }
        : { localization: { locale: "zh-CN" } },
      // D2 / D19：与构建期、/api/v1 文档共用同一实现与进程级缓存。
      spec: () => getOpenApiSpec(),
    }),
  ],
  // 业务码不在 COMMON_ERROR_STATUS_MAP 内，不扩展会被降级为 500（契约 §9.2 语义丢失）
  errorStatusMap: {
    ...COMMON_ERROR_STATUS_MAP,
    ...BUSINESS_ERROR_STATUS_MAP,
    ...RULE_DATA_ERROR_STATUS_MAP,
  },
});

/**
 * 请求上下文（headers / requestId / ip）。
 *
 * A-25：ip 经 `@/lib/net/client-ip` 唯一解析器（TRUSTED_PROXIES 从右向左
 * 剥离；不可信定源 → null → "unknown" 占位），替代旧「XFF 取左值」——
 * 攻击者伪造 `X-Forwarded-For: 1.2.3.4` 不再影响限流/审计归属。
 */
function buildContext(request: NextRequest, requestId: string, traceId: string): Context {
  return {
    headers: request.headers,
    user: null,
    authType: "none",
    requestId,
    traceId,
    ip: resolveClientIp(request.headers) ?? "unknown",
    signal: request.signal,
  };
}

/** 统一分发：RPC 通道优先，未命中转 OpenAPI 通道（契约 REST 路径） */
async function dispatch(request: NextRequest): Promise<Response> {
  const requestId = resolveRequestId(request.headers);
  const traceId = resolveTraceId(request.headers, requestId);
  return runWithRequestId(
    requestId,
    async () => {
      const context = buildContext(request, requestId, traceId);
      const common = { context, prefix: "/api/rpc" as const };

      const rpcResult = await rpcHandler.handle(request, common);
      const response = rpcResult.matched
        ? rpcResult.response
        : ((await openapiHandler.handle(request, common))?.response ??
          new Response("Not Found", { status: 404 }));
      const finalResponse = withNoStore(response);
      finalResponse.headers.set(REQUEST_ID_HEADER, requestId);
      finalResponse.headers.set(TRACE_ID_HEADER, traceId);
      return finalResponse;
    },
    traceId,
  );
}

/** GET 入口 */
export async function GET(request: NextRequest) {
  return dispatch(request);
}

/** POST 入口（写操作） */
export async function POST(request: NextRequest) {
  return dispatch(request);
}

/** PUT 入口（v2 契约含 PUT 端点，如 oauth 角色规则 upsert） */
export async function PUT(request: NextRequest) {
  return dispatch(request);
}

/** PATCH 入口 */
export async function PATCH(request: NextRequest) {
  return dispatch(request);
}

/** DELETE 入口 */
export async function DELETE(request: NextRequest) {
  return dispatch(request);
}

/** HEAD 入口（HeadMethodHandlerPlugin 将 HEAD 回退为同路径 GET，响应体被丢弃） */
export async function HEAD(request: NextRequest) {
  return dispatch(request);
}

const ALLOWED_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";

/** OPTIONS：显式方法发现，避免框架默认响应与路由能力漂移（D13）。 */
export function OPTIONS(): Response {
  return new Response(null, {
    status: 204,
    headers: { allow: ALLOWED_METHODS, "cache-control": "no-store" },
  });
}
