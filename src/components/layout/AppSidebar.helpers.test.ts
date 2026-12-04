/**
 * AppSidebar.helpers 测试（路由树工具纯函数：匹配链/翻译/过滤/菜单管线）。
 */
import { describe, expect, it } from "bun:test";

import { adminRouteConfig } from "@/config/admin-routes";
import type { RouteConfig } from "@/config/types";
import { CONTRACT_PERMISSION_POINTS } from "@/lib/auth/permission-catalog";

import {
  buildNavItems,
  filterVisibleRoutes,
  findRouteTrail,
  resolveRouteConfig,
  translateRoutes,
} from "./AppSidebar.helpers";

describe("findRouteTrail", () => {
  const routes: RouteConfig[] = [
    { path: "/dashboard", name: "home", routes: [{ path: "/dashboard/users/:id", name: "detail" }] },
  ];

  it("精确匹配返回根路由", () => {
    const trail = findRouteTrail(routes, "/dashboard");
    expect(trail.map((r) => r.path)).toEqual(["/dashboard"]);
  });

  it("动态段匹配子路由并返回整条链", () => {
    const trail = findRouteTrail(routes, "/dashboard/users/42");
    expect(trail.map((r) => r.path)).toEqual(["/dashboard", "/dashboard/users/:id"]);
  });

  it("未匹配返回空数组", () => {
    expect(findRouteTrail(routes, "/other")).toEqual([]);
  });
});

describe("translateRoutes", () => {
  it("按 key 翻译 name，缺失时回退原名", () => {
    const routes: RouteConfig[] = [{ path: "/a", name: "nav.a", routes: [{ path: "/a/b", name: "no-dict" }] }];
    const translated = translateRoutes(routes, (key) => (key === "nav.a" ? "翻译A" : undefined));
    expect(translated[0]?.name).toBe("翻译A");
    expect(translated[0]?.routes?.[0]?.name).toBe("no-dict");
  });
});

describe("filterVisibleRoutes", () => {
  const routes: RouteConfig[] = [
    { path: "/a", name: "A", hideInMenu: true },
    { path: "/b", name: "B", requiresAdmin: true },
    { path: "/c", name: "C" },
    { path: "/d", name: "D", routes: [{ path: "/d/1", name: "D1", requiresAdmin: true }] },
  ];

  it("移除 hideInMenu 与 requiresAdmin 项（非管理员）", () => {
    const visible = filterVisibleRoutes(routes, false);
    expect(visible.map((r) => r.path)).toEqual(["/c", "/d"]);
    expect(visible[1]?.routes).toBeUndefined();
  });

  it("管理员保留 requiresAdmin 项", () => {
    const visible = filterVisibleRoutes(routes, true);
    expect(visible.map((r) => r.path)).toEqual(["/b", "/c", "/d"]);
    expect(visible[2]?.routes?.map((r) => r.path)).toEqual(["/d/1"]);
  });
});

describe("buildNavItems", () => {
  it("翻译 + 过滤 + 转菜单项管线", () => {
    const config: RouteConfig = {
      path: "/dashboard",
      routes: [
        { path: "/dashboard/home", name: "nav.home", icon: "home" },
        { path: "/dashboard/admin", name: "nav.admin", requiresAdmin: true },
        { path: "/dashboard/secret", name: "hidden", hideInMenu: true },
      ],
    };
    const items = buildNavItems(config, false, (key) => (key === "nav.home" ? "首页" : undefined));
    expect(items.map((i) => i.title)).toEqual(["首页"]);
    expect(items[0]?.icon).toBe("home");
  });

  it("管理员可见 requiresAdmin 项", () => {
    const config: RouteConfig = {
      path: "/dashboard",
      routes: [{ path: "/dashboard/admin", name: "nav.admin", requiresAdmin: true }],
    };
    const items = buildNavItems(config, true, () => undefined);
    expect(items.map((i) => i.url)).toEqual(["/dashboard/admin"]);
  });
});

describe("resolveRouteConfig（菜单/面包屑同源）", () => {
  it("dashboard 布局返回原始配置（不 merge 扩展）", () => {
    const config = resolveRouteConfig("dashboard");
    expect(config.path).toBe("/dashboard");
    expect(JSON.stringify(config.routes ?? [])).not.toContain("/admin/rule-data");
  });

  it("admin 布局合并内部层导航扩展（扩展菜单对面包屑可见）", () => {
    const config = resolveRouteConfig("admin");
    const paths = JSON.stringify(config.routes ?? []);
    expect(paths).toContain("/admin/user-data");
    expect(paths).toContain("/admin/rule-data");
  });

  it("扩展菜单链可被 findRouteTrail 匹配（面包屑数据可用）", () => {
    const config = resolveRouteConfig("admin");
    const trail = findRouteTrail([config], "/admin/rule-data");
    expect(trail.map((r) => r.path)).toEqual(["/admin", "/admin/user-data", "/admin/rule-data"]);
  });
});

describe("filterVisibleRoutes（P2-10 权限点过滤）", () => {
  const routes: RouteConfig[] = [
    { path: "/admin", name: "nav.admin.dashboard" },
    {
      path: "/admin/users-organizations",
      name: "nav.admin.groupUsersOrgs",
      isGroup: true,
      routes: [
        { path: "/admin/users", name: "nav.admin.users", permission: "users.view" },
        { path: "/admin/roles", name: "nav.admin.roles", permission: "roles.view" },
      ],
    },
    { path: "/admin/system", name: "nav.admin.system", permission: "system.edit" },
  ];

  it("省略权限集合时不按权限点过滤（既有调用面行为不变）", () => {
    const visible = filterVisibleRoutes(routes, true);
    expect(visible.map((r) => r.path)).toEqual(["/admin", "/admin/users-organizations", "/admin/system"]);
    expect(visible[1]?.routes?.map((r) => r.path)).toEqual(["/admin/users", "/admin/roles"]);
  });

  it("无权限项隐藏；分组子项全隐时分组本身消失", () => {
    const visible = filterVisibleRoutes(routes, true, ["users.view"]);
    expect(visible.map((r) => r.path)).toEqual(["/admin", "/admin/users-organizations"]);
    expect(visible[1]?.routes?.map((r) => r.path)).toEqual(["/admin/users"]);
  });

  it("空权限集合 → 仅保留无 permission 的菜单项", () => {
    expect(filterVisibleRoutes(routes, true, []).map((r) => r.path)).toEqual(["/admin"]);
  });

  it("admin 全量权限点 → 所有菜单项可见（admin 短路，无回归）", () => {
    const visible = filterVisibleRoutes(routes, true, [...CONTRACT_PERMISSION_POINTS]);
    expect(visible.map((r) => r.path)).toEqual(["/admin", "/admin/users-organizations", "/admin/system"]);
    expect(visible[1]?.routes).toHaveLength(2);
  });

  it("赋予单个权限点即放行对应叶子项", () => {
    expect(filterVisibleRoutes(routes, true, ["system.edit"]).map((r) => r.path)).toEqual(["/admin", "/admin/system"]);
  });

  it("有页面的父项即使子项全隐也保留（A12 详情子项 hideInMenu 场景）", () => {
    const withHiddenChild: RouteConfig[] = [
      {
        path: "/admin/app-business",
        name: "nav.admin.groupAppBusiness",
        isGroup: true,
        routes: [
          {
            path: "/admin/app-accounts",
            name: "nav.admin.appAccounts",
            routes: [
              {
                path: "/admin/app-accounts/:accountId",
                name: "nav.admin.appAccountDetail",
                hideInMenu: true,
              },
            ],
          },
        ],
      },
    ];
    const visible = filterVisibleRoutes(withHiddenChild, true, []);
    expect(visible.map((r) => r.path)).toEqual(["/admin/app-business"]);
    expect(visible[0]?.routes?.map((r) => r.path)).toEqual(["/admin/app-accounts"]);
  });

  it("纯分组子项全隐时整组消失", () => {
    const groupOnly: RouteConfig[] = [
      {
        path: "/admin/empty-group",
        name: "nav.admin.groupOperations",
        isGroup: true,
        routes: [{ path: "/admin/x", name: "nav.admin.x", permission: "content.manage" }],
      },
    ];
    expect(filterVisibleRoutes(groupOnly, true, [])).toEqual([]);
  });
});

describe("buildNavItems（P2-10 真实 admin 配置）", () => {
  const ADMIN_MENU_PATHS = [
    "/admin/users",
    "/admin/organizations",
    "/admin/roles",
    "/admin/oauth-providers",
    "/admin/api-keys",
    "/admin/audit/login-log",
    "/admin/audit/operation-log",
    "/admin/content/banners",
    "/admin/content/announcements",
    "/admin/notifications",
    "/admin/email",
    "/admin/system/sms",
    "/admin/system",
    "/admin/status",
  ];
  it("admin 全量权限点 → 既有管理菜单零隐藏", () => {
    const items = buildNavItems(adminRouteConfig, true, () => undefined, [...CONTRACT_PERMISSION_POINTS]);
    const dumped = JSON.stringify(items);
    for (const path of ADMIN_MENU_PATHS) expect(dumped).toContain(path);
  });

  it("空权限集合 → 仅「工作台」保留（权限点覆盖全部管理菜单）", () => {
    const items = buildNavItems(adminRouteConfig, true, () => undefined, []);
    expect(items.map((item) => item.url)).toEqual(["/admin"]);
  });
});
