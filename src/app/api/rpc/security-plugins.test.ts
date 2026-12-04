/**
 * 用户故事：作为安全专家，我希望 oRPC 通道挂载请求体上限、超时中止、
 * 超时中止与跨站导航 GET 拒绝插件，以便官方实现纵深覆盖已知攻击面
 * （W6/W8，行动方案 B 组）。
 *
 * 验收策略（对抗审计 F/H 组 P0 后重排）：
 * 1. 本文件只做**装配契约**：route.ts 生产/非生产插件集合精确定义。
 * 2. 413 体积上限与 GET CSRF 403 的**行为**不再用 `it.skipIf(DOM_REGISTERED)`
 *    跳过——test-setup 全局注册 happy-dom 会剥离 `Sec-Fetch-*` 并让 oRPC body
 *    解析走 malformed 400，本环境无法如实断言；改由真 HTTP 通道验证：
 *    `tests/e2e/security-plugins.spec.ts`（CI Integration 作业执行）。
 */
import { describe, it, expect } from "bun:test";

import {
  GetMethodCsrfProtectionHandlerPlugin,
  HeadMethodHandlerPlugin,
  RequestLimitHandlerPlugin,
  ResponseHeadersHandlerPlugin,
  TimeoutHandlerPlugin,
} from "@orpc/server/plugins";

import type { Context } from "@/server/context";
import { createSecurityPlugins } from "@/server/security-plugins";

describe("oRPC 安全插件装配（W6/W8）", () => {
  it("默认装配：响应头/请求体限制/超时/HEAD，不含 CSRF", () => {
    const plugins = createSecurityPlugins().map((plugin) => plugin.constructor);
    expect(plugins).toEqual([
      ResponseHeadersHandlerPlugin,
      RequestLimitHandlerPlugin,
      TimeoutHandlerPlugin,
      HeadMethodHandlerPlugin,
    ]);
  });

  it("OpenAPI 通道可追加 CSRF，且 body 上限参数化", () => {
    const plugins = createSecurityPlugins({ maxBodySize: 6 * 1024 * 1024, csrf: true });
    const constructors = plugins.map((plugin) => plugin.constructor);
    expect(constructors).toContain(GetMethodCsrfProtectionHandlerPlugin);
    expect(constructors).toContain(RequestLimitHandlerPlugin);
  });

  it("插件实例类型保留泛型上下文（route.ts 的装配签名）", () => {
    const [responseHeaders, requestLimit] = createSecurityPlugins();
    // 类型层断言：装配产物是带 Context 泛型的插件实例（编译期即验证）
    const typed: Array<
      | ResponseHeadersHandlerPlugin<Context>
      | RequestLimitHandlerPlugin<Context>
      | TimeoutHandlerPlugin<Context>
      | HeadMethodHandlerPlugin<Context>
    > = [responseHeaders!, requestLimit!];
    expect(typed).toHaveLength(2);
  });
});
