/**
 * JSON 结构收窄单测（issue #210）。
 *
 * 用户故事：类型感知 lint 清零——未知 JSON 结构必须经运行期守卫后再消费。
 */
import { describe, expect, it } from "bun:test";

import { recordOf } from "@/db/rows";

import { asRecord, jsonArray, jsonObject } from "./json";

describe("json helpers", () => {
  it("jsonObject 只接受纯对象并保留引用", () => {
    const source = { a: 1 };
    const record = jsonObject(source);
    expect(record).toBe(source);
    expect(jsonObject([])).toBeNull();
    expect(jsonObject(null)).toBeNull();
    expect(jsonObject("x")).toBeNull();
  });

  it("asRecord 对非对象返回空对象", () => {
    expect(asRecord(null)).toEqual({});
    expect(asRecord("x")).toEqual({});
  });

  it("jsonArray 复制数组元素", () => {
    expect(jsonArray([1, "a"])).toEqual([1, "a"]);
    expect(jsonArray({})).toBeNull();
  });

  it("recordOf 复用 jsonObject", () => {
    const source = { a: 1 };
    expect(recordOf(source)).toBe(source);
    expect(recordOf([1])).toBeNull();
  });
});
