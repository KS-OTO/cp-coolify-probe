import { describe, expect, it } from "bun:test";

/**
 * mockHasPermission 测试工具导出契约（oRPC 测试注入）。
 */
describe("mock-has-permission 导出", () => {
  it("导出 mock 工厂", async () => {
    const mod = await import("./mock-has-permission");
    expect(mod.mockHasPermission).toBeDefined();
  });
});
