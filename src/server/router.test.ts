/**
 * oRPC 路由聚合测试
 *
 * - router 顶层结构：包含 users 子路由
 * - 每个子路由包含对应 contract 的 procedure
 * - Router 类型可从 router 对象推断
 */
import { describe, it, expect, mock } from "bun:test";

mock.module("server-only", () => ({}));

import { router } from "./router";

describe("oRPC 路由聚合 (src/server/router.ts)", () => {
  it("应该导出包含 users 子路由的 router 对象", () => {
    expect(router).toBeDefined();
    expect(router.users).toBeDefined();
  });

  it("users 子路由应该包含 contract 定义的 procedure", () => {
    const users = router.users as Record<string, unknown>;
    expect(users.list).toBeDefined();
    expect(users.get).toBeDefined();
    expect(users.create).toBeDefined();
    expect(users.update).toBeDefined();
    expect(users.setStatus).toBeDefined();
    expect(users.delete).toBeDefined();
    expect(users.dashboard).toBeDefined();
    expect(users.forceLogout).toBeDefined();
    expect(users.sessions).toBeDefined();
    expect(users.batchStatus).toBeDefined();
    expect(users.batchRole).toBeDefined();
    expect(users.batchDelete).toBeDefined();
  });

  it("每个 procedure 应该是 oRPC Procedure 实例（object 类型）", () => {
    const users = router.users as Record<string, unknown>;
    for (const key of Object.keys(users)) {
      expect(typeof users[key]).toBe("object");
      expect(users[key]).not.toBeNull();
    }
  });

  it("Router 类型应该能从 router 对象正确推断", () => {
    // 类型层面验证：router 结构可赋值给 Router 类型
    type Router = typeof router;
    const check: Router = router;
    expect(check).toBeDefined();
  });

  it("内部扩展域 ruleDataAdmin 应已展开进根 router（五 procedure；接线丢失即 Admin 页全 404）", () => {
    // 回归锚点（2026-09-21 测试完整性排查）：此前仅断言 users 域，
    // internalAdminRouter spread 缺失/键名漂移单测全绿
    const ruleDataAdmin = router.ruleDataAdmin as Record<string, unknown> | undefined;
    expect(ruleDataAdmin).toBeDefined();
    expect(Object.keys(ruleDataAdmin ?? {}).toSorted()).toEqual(["downloadUrl", "list", "preview", "remove", "stats"]);
  });
});
