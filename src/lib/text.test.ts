/**
 * displayText 单元测试（issue #210）。
 *
 * 用户故事：类型感知 lint 清零——展示文本不得把对象默认字符串化。
 */
import { describe, expect, it } from "bun:test";

import { displayText } from "./text";

describe("displayText", () => {
  it("保留字符串与原始值文本", () => {
    expect(displayText("abc")).toBe("abc");
    expect(displayText(12)).toBe("12");
    expect(displayText(true)).toBe("true");
  });

  it("读取 Intlayer 节点的 value", () => {
    expect(displayText({ value: "标题" })).toBe("标题");
    expect(displayText({ value: 3 })).toBe("3");
  });

  it("空值与普通对象使用 fallback，不产生 [object Object]", () => {
    expect(displayText(null, "-")).toBe("-");
    expect(displayText({ id: "x" }, "-")).toBe("-");
    expect(displayText({ id: "x" })).toBe("");
  });

  it("数组逐项格式化", () => {
    expect(displayText(["a", 1])).toBe("a, 1");
  });

  it("Date 使用 ISO 文本", () => {
    expect(displayText(new Date("2026-01-02T00:00:00.000Z"))).toBe("2026-01-02T00:00:00.000Z");
  });
});
