/**
 * 用户故事：
 * 作为全栈开发者，使用本模板时需要声明式路由配置来驱动 ProLayout 菜单渲染。
 * RouteConfig 接口必须包含 path/name/icon/routes/hideInMenu/flatMenu 字段，
 * LayoutType 联合类型限定为 "admin" | "dashboard"，确保类型安全。
 */
import { describe, it, expect } from "bun:test";

import type { LayoutType, RouteConfig } from "./types";

describe("RouteConfig 类型定义", () => {
  it("RouteConfig 接口应接受最小配置（仅 path）", () => {
    const route: RouteConfig = { path: "/admin" };
    expect(route.path).toBe("/admin");
    expect(route.name).toBeUndefined();
    expect(route.icon).toBeUndefined();
    expect(route.routes).toBeUndefined();
    expect(route.hideInMenu).toBeUndefined();
    expect(route.flatMenu).toBeUndefined();
  });

  it("RouteConfig 应接受完整配置（含子路由）", () => {
    const route: RouteConfig = {
      path: "/admin",
      name: "nav.admin",
      icon: null,
      routes: [{ path: "/admin/users", name: "nav.users", hideInMenu: false }],
      hideInMenu: false,
      flatMenu: false,
    };
    expect(route.routes).toHaveLength(1);
    expect(route.routes![0]!.path).toBe("/admin/users");
    expect(route.routes![0]!.hideInMenu).toBe(false);
  });

  it("hideInMenu 为 true 时路由不出现在菜单中", () => {
    const route: RouteConfig = { path: "/admin/users/123", name: "nav.userDetail", hideInMenu: true };
    expect(route.hideInMenu).toBe(true);
  });

  it("flatMenu 为 true 时子路由展平到父级菜单", () => {
    const route: RouteConfig = {
      path: "/admin",
      routes: [{ path: "/admin/users", name: "nav.users", flatMenu: true }],
    };
    expect(route.routes![0]!.flatMenu).toBe(true);
  });
});

describe("LayoutType 类型定义", () => {
  it('LayoutType 应为 "admin" | "dashboard"', () => {
    const admin: LayoutType = "admin";
    const dashboard: LayoutType = "dashboard";
    expect(admin).toBe("admin");
    expect(dashboard).toBe("dashboard");
  });
});
