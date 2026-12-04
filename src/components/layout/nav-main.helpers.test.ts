/**
 * nav-main.helpers 测试（RouteConfig 树 → NavMainItem 纯函数）。
 */
import { describe, expect, it } from "bun:test";

import { toNavMainItems } from "./nav-main.helpers";

describe("toNavMainItems", () => {
  it("将 RouteConfig 树转为 NavMainItem", () => {
    const items = toNavMainItems([
      {
        path: "/dashboard",
        name: "首页",
        icon: "home",
        routes: [{ path: "/dashboard/api-keys", name: "API Keys" }],
      },
    ]);
    expect(items[0]).toMatchObject({ title: "首页", url: "/dashboard", icon: "home" });
    expect(items[0].items).toHaveLength(1);
  });

  it("无 name/icon 时回退 path 并省略可选字段", () => {
    const items = toNavMainItems([{ path: "/plain" }]);
    expect(items[0]).toMatchObject({ title: "/plain", url: "/plain" });
    expect(items[0].icon).toBeUndefined();
    expect(items[0].items).toBeUndefined();
  });
});
