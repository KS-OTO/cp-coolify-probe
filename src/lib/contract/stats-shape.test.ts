/**
 * 统计载荷公共形状单测（P3-01）。
 *
 * 这些工具决定「400 还是 422」的分流，判定过宽会让非法值溜进集合校验，
 * 判定过严会把可接受的值打成 422，故逐条锁边界。
 */
import { describe, expect, it } from "bun:test";

import {
  booleanValue,
  clientDay,
  fail,
  integerArray,
  integerValue,
  objectValue,
  sum,
  timestampValue,
} from "@/lib/contract/stats-shape";

describe("stats-shape", () => {
  it("整数取值：只认有限整数，浮点/NaN/Infinity/字符串一律 null", () => {
    expect(integerValue(0)).toBe(0);
    expect(integerValue(-3)).toBe(-3);
    expect(integerValue(1.5)).toBeNull();
    expect(integerValue(Number.NaN)).toBeNull();
    expect(integerValue(Number.POSITIVE_INFINITY)).toBeNull();
    expect(integerValue("3")).toBeNull();
    expect(integerValue(null)).toBeNull();
  });

  it("布尔取值：缺省按 false，非布尔返回 null", () => {
    expect(booleanValue(undefined)).toBe(false);
    expect(booleanValue(true)).toBe(true);
    expect(booleanValue(false)).toBe(false);
    expect(booleanValue("true")).toBeNull();
    expect(booleanValue(1)).toBeNull();
  });

  it("时间解析：接受 ISO 串，拒绝非串与不可解析", () => {
    expect(timestampValue("2026-11-20T00:00:00.000Z")?.toISOString()).toBe("2026-11-20T00:00:00.000Z");
    expect(timestampValue("not-a-date")).toBeNull();
    expect(timestampValue(1_700_000_000)).toBeNull();
    expect(timestampValue(null)).toBeNull();
  });

  it("客户端日按 tzOffsetMinutes 折算", () => {
    const at = new Date("2026-11-20T20:00:00.000Z");
    expect(clientDay(at, 0)).toBe("2026-11-20");
    expect(clientDay(at, 480)).toBe("2026-11-21");
    expect(clientDay(at, -720)).toBe("2026-11-20");
  });

  it("整数数组：逐元素判定，命中非整数即整组 null", () => {
    expect(integerArray([1, 2, 3])).toEqual([1, 2, 3]);
    expect(integerArray([])).toEqual([]);
    expect(integerArray([1, 2.5])).toBeNull();
    expect(integerArray([1, "2"])).toBeNull();
    expect(integerArray("1,2")).toBeNull();
  });

  it("求和与对象判定", () => {
    expect(sum([1, 2, 3])).toBe(6);
    expect(sum([])).toBe(0);
    expect(objectValue({ a: 1 })).toEqual({ a: 1 });
    expect(objectValue([])).toBeNull();
    expect(objectValue(null)).toBeNull();
    expect(objectValue("x")).toBeNull();
  });

  it("fail 生成定位明确的违规结果，data 缺省时不出现该键", () => {
    expect(fail("EC-68", "topDomains", "over_max_domains")).toEqual({
      ok: false,
      violation: { code: "EC-68", field: "topDomains", reason: "over_max_domains" },
    });
    expect(fail("EC-76", "body", "too_large", { bytes: 4 }).violation.data).toEqual({ bytes: 4 });
  });
});
