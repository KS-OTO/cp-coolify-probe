/**
 * oRPC 安全插件组工厂（W6/W7/W8 / B3 / D5 / D9 / D13）。
 *
 * @remarks
 * - ResponseHeaders：提供 `context.resHeaders`，用于 `X-Request-Id`、`Retry-After`
 *   与 better-auth 刷新 cookie 回写。
 * - RequestLimit：按挂载点参数化 body 上限（/api/rpc 2MB、/api/v1 6MB）。
 * - Timeout：中止信号传递给 procedure；官方插件只 abort，不自动 504。
 * - HeadMethod：把 HEAD 映射到同路径 GET，并丢弃响应体。
 * - GetMethodCsrfProtection：OpenAPI 与 RPC handler 都需防护跨站顶层 GET。
 */
import {
  GetMethodCsrfProtectionHandlerPlugin,
  HeadMethodHandlerPlugin,
  RequestLimitHandlerPlugin,
  ResponseHeadersHandlerPlugin,
  TimeoutHandlerPlugin,
} from "@orpc/server/plugins";

/** /api/rpc 业务 JSON 上限（无文件上传端点）。 */
export const MAX_BODY_SIZE = 2 * 1024 * 1024;
/** /api/v1 App REST 上限（5MB 文件 + multipart 边界/表单开销）。 */
export const APP_REST_MAX_BODY_SIZE = 6 * 1024 * 1024;

/** 生产响应超时：常规业务 30s；流式响应全程上限 5 分钟（官方 TimeoutHandlerPlugin 语义） */
export const HANDLER_TIMEOUT_MS = 30_000;
export const STREAMING_TIMEOUT_MS = 300_000;

export interface SecurityPluginOptions {
  /** 解压后请求体上限（字节）。 */
  maxBodySize?: number;
  /** 是否挂载跨站顶层导航 GET 防护（OpenAPI 与 RPC handler 都需要）。 */
  csrf?: boolean;
}

/**
 * 构建安全插件组（每次调用返回新实例，避免跨 handler 共享有状态插件）。
 */
export function createSecurityPlugins(options: SecurityPluginOptions = {}) {
  const { maxBodySize = MAX_BODY_SIZE, csrf = false } = options;
  return [
    new ResponseHeadersHandlerPlugin(),
    new RequestLimitHandlerPlugin({ maxBodySize }),
    new TimeoutHandlerPlugin({
      timeout: HANDLER_TIMEOUT_MS,
      streamingTimeout: STREAMING_TIMEOUT_MS,
    }),
    new HeadMethodHandlerPlugin(),
    ...(csrf ? [new GetMethodCsrfProtectionHandlerPlugin()] : []),
  ];
}
