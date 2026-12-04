/**
 * oRPC 类型安全客户端（browser，W12 全面官方化）。
 *
 * 用户故事：作为 API 调用开发者，我希望客户端自带超时与限流重试能力，
 * 以便弱网/挂起场景下请求可预期地中断与自愈（US-API-04）。
 *
 * @remarks
 * - 官方 Server-Side Clients / Client-Side Clients 模式：createORPCClient +
 *   RPCLink 指向同源 /api/rpc（会话 Cookie 自动携带）
 * - W12/R9（应用尽用）：手写 fetch 包装（AbortController 超时 + GET 盲重试）
 *   已删除，替换为官方链接插件：
 *   - TimeoutLinkPlugin：65s 超时，AbortError 语义 + signal 正确传播
 *   - RetryAfterLinkPlugin：依据服务端 429/503 + Retry-After 自动重试
 *     （≤3 次 / 单次等待 60s 上限），等待窗口必须小于总超时，否则重试被
 *     Timeout 先中断（D3：旧 15s 总超时 < 60s Retry-After 窗口）
 * - 页面交互优先走 Server Actions（W13-c 迁移后经 orpc.server.ts 直调
 *   procedures）；本客户端面向外部 API 消费/客户端直调场景
 */
import { createORPCClient } from "@orpc/client";
import type { RouterClient } from "@orpc/server";

import { RPCLink } from "@orpc/client/fetch";
import { RetryAfterLinkPlugin, TimeoutLinkPlugin } from "@orpc/client/plugins";

import type { Router } from "@/server/router";

/** 客户端总超时（毫秒）：覆盖三次重试 + 单次 60s 等待窗口。 */
export const CLIENT_TIMEOUT_MS = 65_000;

/** 单次 Retry-After 等待上限：服务端窗口 60s，留 5s 给传输与重放。 */
export const CLIENT_RETRY_AFTER_TIMEOUT_MS = 60_000;

/** 官方链接插件组（导出供装配断言：W12/R9 应用尽用，无自建网络层） */
export const CLIENT_PLUGINS = [
  new TimeoutLinkPlugin({ timeout: CLIENT_TIMEOUT_MS }),
  new RetryAfterLinkPlugin({ timeout: CLIENT_RETRY_AFTER_TIMEOUT_MS }),
];

/** RPC link（指向本服务 /api/rpc，同源会话 Cookie 自动携带） */
const link = new RPCLink({
  url: "/api/rpc",
  plugins: CLIENT_PLUGINS,
});

/**
 * oRPC 客户端实例。
 *
 * 调用约定：`client.users.list({ page: 1 })`——路径与输入经运行时
 * Proxy 解析；返回 Promise<output>。
 */
export const client: RouterClient<Router> = createORPCClient(link);
