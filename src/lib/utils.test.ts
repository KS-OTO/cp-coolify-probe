/**
 * 通用工具函数测试（src/lib/utils.ts）
 *
 * - cn：合并 class 字符串；tailwind-merge 冲突类以后者为准
 * - 支持条件对象/数组输入
 *
 * cn 迁移（issue #63）后 `cn` 由 npm 包 `cn` 提供，本测试经兼容出口验证转发语义。
 */
import { describe, it, expect } from "bun:test";

import { cn } from "./utils";

describe("cn（class 合并工具）", () => {
  it("合并多个字符串 class", () => {
    expect(cn("a", "b", "c")).toBe("a b c");
  });

  it("条件对象：真值键保留，假值键丢弃", () => {
    expect(cn("base", { active: true, hidden: false })).toBe("base active");
  });

  it("数组输入递归展开", () => {
    expect(cn(["a", ["b", "c"]])).toBe("a b c");
  });

  it("tailwind-merge 冲突类以后者为准（p-2 p-4 → p-4）", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });

  it("非冲突类全部保留", () => {
    expect(cn("px-2", "py-3")).toBe("px-2 py-3");
  });

  it("falsy 输入被忽略", () => {
    expect(cn("a", undefined, null, false, 0, "")).toBe("a");
  });
});
