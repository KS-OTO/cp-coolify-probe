/**
 * A13 详情页纯函数助手测试：tab 解析与错误码读取。
 */

import { describe, expect, it } from "bun:test";

import { readErrorCode, readTab, TABS } from "./account-detail-helpers";

describe("readTab", () => {
  it("合法 tab 透传，非法回退概览", () => {
    expect(readTab("devices")).toBe("devices");
    expect(readTab("legacy")).toBe("legacy");
    expect(readTab("bogus")).toBe("overview");
    expect(readTab(null)).toBe("overview");
  });

  it("白名单顺序即 URL 键顺序", () => {
    expect([...TABS]).toEqual(["overview", "policy", "devices", "activity", "legacy"]);
  });
});

describe("readErrorCode", () => {
  it("读取 code 字段，缺失时回落 INTERNAL_ERROR", () => {
    expect(readErrorCode({ code: "NOT_FOUND" })).toBe("NOT_FOUND");
    expect(readErrorCode({ code: 42 })).toBe("INTERNAL_ERROR");
    expect(readErrorCode(null)).toBe("INTERNAL_ERROR");
    expect(readErrorCode("boom")).toBe("INTERNAL_ERROR");
  });
});
