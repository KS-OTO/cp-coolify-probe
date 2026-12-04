/**
 * `appBusinessNavExtension` 单测：「APP 业务」分组形状、字典 key、面包屑可达性。
 */
import { describe, expect, it } from "bun:test";

import { findRouteTrail } from "@/components/layout/AppSidebar.helpers";
import { iconRegistry } from "@/config/icon-registry";

import { appBusinessNavExtension } from "./nav";

const group = appBusinessNavExtension.items[0];
const accountsRoute = group.routes?.[0];

describe("appBusinessNavExtension", () => {
  it("挂载于 /admin，恰一个一级组", () => {
    expect(appBusinessNavExtension.parentPath).toBe("/admin");
    expect(appBusinessNavExtension.items).toHaveLength(1);
    expect(group.path).toBe("/admin/app-business");
    expect(group.requiresAdmin).toBe(true);
    expect(group.hideInMenu).toBeUndefined();
  });

  it("组与子项使用 layout 字典 key 及白名单图标", () => {
    expect(group.name).toBe("nav.admin.groupAppBusiness");
    expect(group.icon).toBe("shield");
    expect(iconRegistry[group.icon ?? ""]).toBeDefined();
    expect(accountsRoute?.name).toBe("nav.admin.appAccounts");
    expect(iconRegistry[accountsRoute?.icon ?? ""]).toBeDefined();
  });

  it("可见子项恰一个：/admin/app-accounts", () => {
    const visible = (group.routes ?? []).filter((route) => route.hideInMenu !== true);
    expect(visible).toHaveLength(1);
    expect(visible[0]?.path).toBe("/admin/app-accounts");
  });

  it("详情路由 hideInMenu 登记（A13 嵌套、A14 与可见项同级）", () => {
    const accountDetail = accountsRoute?.routes?.[0];
    expect(accountDetail).toMatchObject({
      path: "/admin/app-accounts/:accountId",
      name: "nav.admin.appAccountDetail",
      hideInMenu: true,
      requiresAdmin: true,
    });
    const policyDetail = (group.routes ?? []).find((route) => route.path.startsWith("/admin/policies"));
    expect(policyDetail).toMatchObject({
      path: "/admin/policies/:policyId",
      name: "nav.admin.policyDetail",
      hideInMenu: true,
    });
  });

  it("findRouteTrail 可解析 A12/A13/A14 三级面包屑", () => {
    const trailFor = (pathname: string): string[] =>
      findRouteTrail([{ path: "/admin", name: "nav.admin", routes: appBusinessNavExtension.items }], pathname).map(
        (route) => route.path,
      );

    expect(trailFor("/admin/app-accounts")).toEqual(["/admin", "/admin/app-business", "/admin/app-accounts"]);
    expect(trailFor("/admin/app-accounts/acc_demo01")).toEqual([
      "/admin",
      "/admin/app-business",
      "/admin/app-accounts",
      "/admin/app-accounts/:accountId",
    ]);
    expect(trailFor("/admin/policies/pol_demo01")).toEqual([
      "/admin",
      "/admin/app-business",
      "/admin/policies/:policyId",
    ]);
  });
});
