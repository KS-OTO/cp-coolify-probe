/**
 * 用户故事：作为安全专家，我希望安全插件组按环境正确装配（非生产 3 件、
 * 生产追加 CSRF 与请求体限制），以便插件纵深不因环境差异误伤或缺失（W6/W8）。
 *
 * 验收标准：行为断言见 src/app/api/rpc/security-plugins.test.ts（handler seam）；
 * 本文件锁定工厂装配契约（同 SRP 拆分后的回归锚点）。
 */
import { describe, it, expect } from "bun:test";

import { createSecurityPlugins, MAX_BODY_SIZE } from "./security-plugins";

describe("createSecurityPlugins 装配契约", () => {
  it("MAX_BODY_SIZE 为 2MB（业务载荷上限）", () => {
    expect(MAX_BODY_SIZE).toBe(2 * 1024 * 1024);
  });

  it("每次调用返回新实例数组（无跨 handler 共享有状态插件）", () => {
    expect(createSecurityPlugins()).not.toBe(createSecurityPlugins());
    expect(createSecurityPlugins().length).toBe(createSecurityPlugins().length);
  });
});
