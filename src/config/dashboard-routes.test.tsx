/**
 * 用户故事：
 * 作为普通用户，登录后应看到用户前台的侧边栏菜单，包含「工作台」和「设置」两个入口。
 * 管理员用户额外可见「管理后台」入口（由 UnifiedProLayout 根据角色动态注入）。
 */
import { describe, it, expect } from "bun:test";

import { dashboardRouteConfig } from "./dashboard-routes";

describe("dashboardRouteConfig（用户前台路由配置）", () => {
  it("根路径应为 /dashboard", () => {
    expect(dashboardRouteConfig.path).toBe("/dashboard");
  });

  it("应至少包含 2 个一级菜单", () => {
    expect(dashboardRouteConfig.routes).toBeDefined();
    expect(dashboardRouteConfig.routes!.length).toBeGreaterThanOrEqual(2);
  });

  it("应包含「工作台」菜单项", () => {
    const dashboard = dashboardRouteConfig.routes!.find((r) => r.path === "/dashboard");
    expect(dashboard).toBeDefined();
    expect(dashboard!.name).toBeDefined();
  });

  it("A-68：API Keys 不作为一级菜单重复出现（仅设置组子项一条侧边栏入口）", () => {
    const topLevel = dashboardRouteConfig.routes!.filter((r) => r.path === "/dashboard/settings/api-keys");
    expect(topLevel).toHaveLength(0);

    const settings = dashboardRouteConfig.routes!.find((r) => r.path === "/dashboard/settings");
    const child = settings!.routes!.find((r) => r.path === "/dashboard/settings/api-keys");
    expect(child).toBeDefined();
    expect(child!.name).toBe("nav.dashboard.settingsApiKeys");
  });

  it("应包含「个人设置」菜单项", () => {
    const settings = dashboardRouteConfig.routes!.find((r) => r.path === "/dashboard/settings");
    expect(settings).toBeDefined();
    expect(settings!.name).toBeDefined();
  });

  // A-31：组织与待处理邀请必须有站内入口（此前只在邮件里可发现）
  it("应包含「组织与邀请」入口（官方 organizationPlugin settings 视图路径）", () => {
    const organizations = dashboardRouteConfig.routes!.find((r) => r.path === "/dashboard/settings/organizations");
    expect(organizations).toBeDefined();
    expect(organizations!.name).toBe("nav.dashboard.organizations");
    expect(organizations!.icon).toBeDefined();
    // 不得被 hideInMenu 隐藏，否则侧边栏不可发现
    expect(organizations!.hideInMenu).toBeUndefined();
  });
});
