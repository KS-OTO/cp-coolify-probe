/**
 * 路由配置聚合入口测试（src/config/routes.ts）
 *
 * - 重新导出 admin/dashboard 路由配置
 * - 两个配置均为合法 RouteConfig（含 path 与 routes 数组）
 */
import { describe, it, expect } from "bun:test";

import { adminRouteConfig, dashboardRouteConfig } from "./routes";

describe("routes（路由配置聚合入口）", () => {
  it("导出 adminRouteConfig，含 path 与 routes", () => {
    expect(adminRouteConfig).toBeDefined();
    expect(adminRouteConfig.path).toBe("/admin");
    expect(Array.isArray(adminRouteConfig.routes)).toBe(true);
    expect(adminRouteConfig.routes.length).toBeGreaterThan(0);
  });

  it("导出 dashboardRouteConfig，含 path 与 routes", () => {
    expect(dashboardRouteConfig).toBeDefined();
    expect(dashboardRouteConfig.path).toBe("/dashboard");
    expect(Array.isArray(dashboardRouteConfig.routes)).toBe(true);
    expect(dashboardRouteConfig.routes.length).toBeGreaterThan(0);
  });

  it("两个配置的引用与原模块一致（真实重导出）", async () => {
    const { adminRouteConfig: originalAdmin } = await import("./admin-routes");
    const { dashboardRouteConfig: originalDashboard } = await import("./dashboard-routes");
    expect(adminRouteConfig).toBe(originalAdmin);
    expect(dashboardRouteConfig).toBe(originalDashboard);
  });
});
