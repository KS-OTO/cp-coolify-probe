/**
 * 扩展契约单测（cp#111 F-2 seam）：UserDetailTab / NavExtension / mergeNavExtensions。
 */
import { describe, expect, it } from "bun:test";

import type { RouteConfig } from "@/config/types";

import { mergeNavExtensions, type NavExtension } from "./contracts";

const StubComponent = () => null;

describe("UserDetailTab / NavExtension 契约形状", () => {
  it("UserDetailTab 需要 value/label/component", () => {
    const tab = {
      value: "x",
      label: "扩展",
      component: StubComponent,
    } satisfies UserDetailTab;
    expect(tab.value).toBe("x");
  });

  it("NavExtension 需要 parentPath/items", () => {
    const nav: NavExtension = {
      parentPath: "/admin",
      items: [{ path: "/admin/x", name: "x", requiresAdmin: true }],
    };
    expect(nav.items[0].requiresAdmin).toBe(true);
  });
});

describe("mergeNavExtensions", () => {
  const base: RouteConfig = {
    path: "/admin",
    routes: [
      { path: "/admin", name: "nav.admin" },
      {
        path: "/admin/users",
        name: "nav.admin.users",
        routes: [{ path: "/admin/users/:id", hideInMenu: true }],
      },
    ],
  };

  it("空扩展 → 返回原引用（零开销）", () => {
    expect(mergeNavExtensions(base, [])).toBe(base);
  });

  it("命中父路径 → items 追加到 routes 末尾", () => {
    const ext: NavExtension[] = [{ parentPath: "/admin", items: [{ path: "/admin/rule-data", name: "x" }] }];
    const merged = mergeNavExtensions(base, ext);
    expect(merged.routes?.[merged.routes.length - 1].path).toBe("/admin/rule-data");
  });

  it("未命中父路径 → 忽略", () => {
    const ext: NavExtension[] = [{ parentPath: "/nope", items: [{ path: "/x" }] }];
    expect(mergeNavExtensions(base, ext)).toBe(base);
  });

  it("递归合并子树（子路径命中）", () => {
    const ext: NavExtension[] = [{ parentPath: "/admin/users", items: [{ path: "/admin/users-exports", name: "y" }] }];
    const merged = mergeNavExtensions(base, ext);
    const users = merged.routes?.find((r) => r.path === "/admin/users");
    expect(users?.routes?.[users.routes.length - 1].path).toBe("/admin/users-exports");
  });
});
