import { describe, expect, it } from "bun:test";

import { asEnum, dbRows, nullishString, recordOf, rowOf } from "./rows";

describe("dbRows", () => {
  it("原样返回行集引用（数据库边界零拷贝）", () => {
    const rows = [{ id: "a" }];
    expect(dbRows<{ id: string }>(rows)).toBe(rows);
  });

  it("空行集返回空数组", () => {
    expect(dbRows<{ id: string }>([])).toEqual([]);
  });
});

describe("nullishString", () => {
  it("字符串原样返回（含空串）", () => {
    expect(nullishString("x")).toBe("x");
    expect(nullishString("")).toBe("");
  });

  it("非字符串一律为 null", () => {
    expect(nullishString(null)).toBeNull();
    expect(nullishString(undefined)).toBeNull();
    expect(nullishString(1)).toBeNull();
    expect(nullishString({})).toBeNull();
  });
});

describe("recordOf", () => {
  it("纯对象返回自身", () => {
    const value = { a: 1 };
    expect(recordOf(value)).toBe(value);
  });

  it("数组 / null / 原始值为 null", () => {
    expect(recordOf([1])).toBeNull();
    expect(recordOf(null)).toBeNull();
    expect(recordOf("x")).toBeNull();
    expect(recordOf(2)).toBeNull();
  });
});

describe("rowOf", () => {
  it("单行收窄返回原值", () => {
    const row = { id: "a" };
    expect(rowOf<{ id: string }>(row)).toBe(row);
  });
});

describe("asEnum", () => {
  it("枚举内返回值本身", () => {
    expect(asEnum("granted", ["granted", "revoked"] as const, "revoked")).toBe("granted");
  });

  it("枚举外返回回落值", () => {
    expect(asEnum("unknown", ["granted", "revoked"] as const, "revoked")).toBe("revoked");
  });
});
