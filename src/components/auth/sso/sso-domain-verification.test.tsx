import { expect, it } from "bun:test";

import { SsoDomainVerification } from "./sso-domain-verification";

/**
 * `SsoDomainVerification` 组件契约（DNS TXT 发/验 token 卡片）。
 *
 * 端点行为由 `useRequestSsoDomainVerification` / `useVerifySsoDomain` 数据层
 * 覆盖；此处守卫模块可解析与导出面（服务端 `domainVerification.enabled` 为其前置）。
 */
it("sso-domain-verification 组件可加载并导出 SsoDomainVerification", () => {
  expect(typeof SsoDomainVerification).toBe("function");
});
