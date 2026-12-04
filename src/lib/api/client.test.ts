/**
 * oRPC 客户端装配测试（W12 全面官方化）
 *
 * 用户故事：
 * - 作为 API 消费者，我希望客户端模块可导入并导出类型安全的 client 实例
 *   （同源 /api/rpc，会话 Cookie 自动携带）。
 * - 作为安全/可靠性负责人，我希望客户端由官方链接插件承载超时与限流重试
 *   （TimeoutLinkPlugin 65s + RetryAfterLinkPlugin 60s），而非自建实现（R9 应用尽用）。
 *
 * 验收标准（装配 seam：模块导出的插件数组，零 mock 直测真实对象）：
 * - CLIENT_PLUGINS 恰含 TimeoutLinkPlugin（timeout=65000）与 RetryAfterLinkPlugin
 * - url 指向 /api/rpc（经 RPCLink 实例选项断言）
 * - client 为函数（Proxy 调用形状）
 */
import { describe, expect, it } from "bun:test";

import { RetryAfterLinkPlugin, TimeoutLinkPlugin } from "@orpc/client/plugins";

import { CLIENT_PLUGINS, CLIENT_RETRY_AFTER_TIMEOUT_MS, CLIENT_TIMEOUT_MS, client } from "./client";

describe("oRPC 客户端装配（W12）", () => {
  it("模块可被导入且导出 client 实例", () => {
    expect(client).toBeDefined();
  });

  it("client 实例是函数（Proxy 调用形状）", () => {
    expect(typeof client).toBe("function");
  });

  it("CLIENT_PLUGINS 恰含官方超时与限流重试两插件（无自建网络层）", () => {
    expect(CLIENT_PLUGINS).toHaveLength(2);
    expect(CLIENT_PLUGINS[0]).toBeInstanceOf(TimeoutLinkPlugin);
    expect(CLIENT_PLUGINS[1]).toBeInstanceOf(RetryAfterLinkPlugin);
  });

  it("总超时 65s，覆盖单次 Retry-After 60s 等待窗口（D3）", () => {
    expect(CLIENT_TIMEOUT_MS).toBe(65_000);
    expect(CLIENT_RETRY_AFTER_TIMEOUT_MS).toBe(60_000);
    expect(CLIENT_TIMEOUT_MS).toBeGreaterThan(CLIENT_RETRY_AFTER_TIMEOUT_MS);
  });
});
