/**
 * nav 单测（issue #110 US-M1）：/admin 侧边栏「用户数据」一级菜单组形状。
 *
 * 线上验收缺陷回归：name 必须使用 layout 字典 key（三语齐备），
 * 直出文案会被 AppSidebar 翻译管线置空导致菜单不可见。
 */
import { describe, expect, it } from "bun:test";

import { iconRegistry } from "@/config/icon-registry";

import { ruleDataNavExtension } from "./nav";

describe("ruleDataNavExtension", () => {
  it("挂载于 /admin，恰一个一级组菜单项", () => {
    expect(ruleDataNavExtension.parentPath).toBe("/admin");
    expect(ruleDataNavExtension.items).toHaveLength(1);
    expect(ruleDataNavExtension.items[0].path).toBe("/admin/user-data");
    expect(ruleDataNavExtension.items[0].requiresAdmin).toBe(true);
  });

  it("一级组使用 layout 字典 key + 白名单图标（database）", () => {
    const group = ruleDataNavExtension.items[0];
    expect(group.name).toBe("nav.admin.userData");
    expect(group.icon).toBe("database");
  });

  it("子项为 /admin/rule-data（字典 key + requiresAdmin，fail-closed）", () => {
    const routes = ruleDataNavExtension.items[0].routes ?? [];
    expect(routes).toHaveLength(1);
    expect(routes[0]).toEqual({
      path: "/admin/rule-data",
      name: "nav.admin.ruleData",
      icon: "file-text",
      requiresAdmin: true,
    });
  });

  it("子项图标在 icon-registry 白名单内（防动态组件注入）", () => {
    const group = ruleDataNavExtension.items[0];
    for (const item of [group, ...(group.routes ?? [])]) {
      expect(iconRegistry[item.icon ?? ""]).toBeDefined();
    }
  });
});
