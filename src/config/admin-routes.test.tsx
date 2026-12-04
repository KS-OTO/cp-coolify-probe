/**
 * 用户故事：
 * 作为全栈开发者，使用本模板时需要预置的管理后台路由配置来驱动 ProLayout 菜单。
 * admin-routes 按业务域分组为四个一级菜单组：
 * ① 用户与组织（用户管理 / 组织管理 / 角色与权限）
 * ② 认证与安全（OAuth 提供方 / API Keys / 审计日志）
 * ③ 运营内容（Banner / 公告 / 通知）
 * ④ 系统（邮件服务 / 短信服务 / 系统设置 / 运行状态）
 * 工作台保留为独立叶子菜单；详情页（用户详情/角色详情/OAuth 角色规则）
 * 设置 hideInMenu: true 不出现在侧边栏中。
 */
import { describe, it, expect } from "bun:test";

import { RBAC_PERMISSION_POINTS } from "@/lib/auth/permission-catalog";

import { adminRouteConfig } from "./admin-routes";
import type { RouteConfig } from "./types";

/** 在路由树中按 path 查找（含嵌套） */
function findByPath(routes: RouteConfig[] | undefined, path: string): RouteConfig | undefined {
  for (const route of routes ?? []) {
    if (route.path === path) return route;
    const child = findByPath(route.routes, path);
    if (child) return child;
  }
  return undefined;
}

/** 分组内可见子项路径（不含 hideInMenu） */
function visibleChildPaths(path: string): string[] {
  const group = findByPath(adminRouteConfig.routes, path);
  expect(group?.routes, `缺少分组: ${path}`).toBeDefined();
  return (group!.routes ?? []).filter((r) => !r.hideInMenu).map((r) => r.path);
}

describe("adminRouteConfig（管理后台路由配置）", () => {
  it("根路径应为 /admin", () => {
    expect(adminRouteConfig.path).toBe("/admin");
  });

  it("一级菜单按业务域分组（工作台 + 四个分组，顺序稳定）", () => {
    expect(adminRouteConfig.routes?.map((r) => r.path)).toEqual([
      "/admin",
      "/admin/users-organizations",
      "/admin/auth-security",
      "/admin/content",
      "/admin/system-group",
    ]);
  });

  it("「工作台」为顶层叶子菜单", () => {
    const dashboard = adminRouteConfig.routes!.find((r) => r.path === "/admin");
    expect(dashboard).toBeDefined();
    expect(dashboard!.name).toBe("nav.admin.dashboard");
    expect(dashboard!.routes).toBeUndefined();
  });

  it("分组节点自身不是页面（有 name/icon 与子路由）", () => {
    for (const path of [
      "/admin/users-organizations",
      "/admin/auth-security",
      "/admin/content",
      "/admin/system-group",
    ]) {
      const group = adminRouteConfig.routes!.find((r) => r.path === path);
      expect(group, `缺少分组: ${path}`).toBeDefined();
      expect(group!.name).toBeTruthy();
      expect(group!.icon).toBeTruthy();
      expect(group!.routes!.length).toBeGreaterThan(0);
    }
  });

  it("① 用户与组织：用户管理 / 组织管理 / 角色管理（官方 Admin 隐藏）", () => {
    expect(visibleChildPaths("/admin/users-organizations")).toEqual([
      "/admin/users",
      "/admin/organizations",
      "/admin/roles",
    ]);
  });

  it("② 认证与安全：OAuth / API Keys / 登录日志 / 操作日志（日志为直接子项）", () => {
    expect(visibleChildPaths("/admin/auth-security")).toEqual([
      "/admin/oauth-providers",
      "/admin/api-keys",
      "/admin/audit/login-log",
      "/admin/audit/operation-log",
    ]);
    // 回归：日志页曾被包在 /admin/audit 三级分组里 → 侧边栏只渲染两级，入口消失
    expect(findByPath(adminRouteConfig.routes, "/admin/audit")).toBeUndefined();
  });

  it("菜单层级不超过两级（侧边栏 NavMain 只渲染二级，三级子项会被吞掉）", () => {
    function maxDepth(routes: RouteConfig[] | undefined, depth: number): number {
      let deepest = depth;
      for (const route of routes ?? []) {
        deepest = Math.max(deepest, maxDepth(route.routes, depth + 1));
      }
      return deepest;
    }

    expect(maxDepth(adminRouteConfig.routes, 0)).toBeLessThanOrEqual(2);
  });

  it("③ 运营内容：Banner / 公告 / 通知", () => {
    expect(visibleChildPaths("/admin/content")).toEqual([
      "/admin/content/banners",
      "/admin/content/announcements",
      "/admin/notifications",
    ]);
  });

  it("④ 系统：邮件 / 短信 / 系统设置 / 运行状态", () => {
    expect(visibleChildPaths("/admin/system-group")).toEqual([
      "/admin/email",
      "/admin/system/sms",
      "/admin/system",
      "/admin/status",
    ]);
  });

  it("详情页为 hideInMenu 路由（不出现在侧边栏）", () => {
    for (const path of ["/admin/users/:id", "/admin/roles/:id", "/admin/oauth-providers/:providerId/roles"]) {
      const detail = findByPath(adminRouteConfig.routes, path);
      expect(detail, `缺少详情路由: ${path}`).toBeDefined();
      expect(detail!.hideInMenu).toBe(true);
    }
  });

  it("所有叶子路由（无 routes）应有 path", () => {
    function checkPaths(routes: RouteConfig[] | undefined): void {
      for (const r of routes ?? []) {
        expect(r.path).toBeTruthy();
        if (r.routes) checkPaths(r.routes);
      }
    }
    checkPaths(adminRouteConfig.routes);
  });
});

describe("adminRouteConfig 路由-页面存在性（RED-2：菜单不可指向 404）", () => {
  it("每个叶子路由在 src/app/[locale]/admin 下都有对应页面文件", () => {
    const { existsSync } = require("node:fs");
    const { join } = require("node:path");

    const leafPaths: string[] = [];
    const collect = (routes: RouteConfig[] | undefined): void => {
      for (const r of routes ?? []) {
        if (r.routes?.length) collect(r.routes);
        else leafPaths.push(r.path);
      }
    };
    collect(adminRouteConfig.routes);

    const missing: string[] = [];
    for (const path of leafPaths) {
      // /admin/users/:id → src/app/[locale]/admin/users/[id]/page.tsx
      const segments = path
        .replace(/^\/admin/, "")
        .split("/")
        .filter(Boolean)
        .map((seg) => (seg.startsWith(":") ? `[${seg.slice(1)}]` : seg));
      const filePath = join(process.cwd(), "src", "app", "[locale]", "admin", ...segments, "page.tsx");
      if (!existsSync(filePath)) missing.push(path);
    }

    expect(missing).toEqual([]);
  });

  it("P2-10：可见叶子菜单（工作台除外）都声明了合法 RBAC 权限点", () => {
    const points = new Set<string>(RBAC_PERMISSION_POINTS);
    function walk(routes: RouteConfig[] | undefined): void {
      for (const route of routes ?? []) {
        if (route.hideInMenu) continue;
        if (route.routes?.length) {
          walk(route.routes);
          continue;
        }
        // 工作台为登录即可见的入口，不挂权限点
        if (route.path === "/admin") {
          expect(route.permission).toBeUndefined();
          continue;
        }
        expect(route.permission, `缺少 permission: ${route.path}`).toBeDefined();
        expect(points.has(route.permission!), `非法 permission: ${route.permission}`).toBe(true);
      }
    }
    walk(adminRouteConfig.routes);
  });
});
