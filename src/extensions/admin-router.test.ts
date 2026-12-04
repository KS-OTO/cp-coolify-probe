/**
 * 边界接线：内部层 Admin oRPC 路由 merge（内部仓库为真实接线；导出面为空路由表）。
 */
import { describe, expect, it } from "bun:test";

import { internalAdminRouter } from "./admin-router";

describe("internalAdminRouter（内部接线）", () => {
  it("暴露 ruleDataAdmin 域（导出面占位为空对象）", () => {
    expect(internalAdminRouter.ruleDataAdmin).toBeDefined();
  });
});
