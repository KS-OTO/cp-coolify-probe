/**
 * 边界接线：Admin 导航扩展（内部仓库为真实接线；导出面为空占位）。
 */
import { describe, expect, it } from "bun:test";

import { navExtensions } from "./admin-nav";

describe("navExtensions（内部接线）", () => {
  it("注册「用户数据」一级组（/admin 挂载 + requiresAdmin）", () => {
    expect(navExtensions.length).toBeGreaterThanOrEqual(1);
    const ruleData = navExtensions.find((e) => e.parentPath === "/admin");
    expect(ruleData).toBeDefined();
    expect(ruleData?.items[0].path).toBe("/admin/user-data");
    expect(ruleData?.items[0].requiresAdmin).toBe(true);
  });

  it("一级组内含「用户规则数据」子项（/admin/rule-data）", () => {
    const group = navExtensions.find((e) => e.parentPath === "/admin")?.items[0];
    expect(group?.routes?.[0]?.path).toBe("/admin/rule-data");
    expect(group?.routes?.[0]?.requiresAdmin).toBe(true);
  });
});
