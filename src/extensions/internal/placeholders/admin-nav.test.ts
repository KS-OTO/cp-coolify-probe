/**
 * 占位：Admin 导航扩展（导出面替换落点，空注册断言）。
 */
import { describe, expect, it } from "bun:test";

import { navExtensions } from "./admin-nav";

describe("placeholders/admin-nav", () => {
  it("空注册（导出面无内部菜单）", () => {
    expect(navExtensions).toEqual([]);
  });
});
