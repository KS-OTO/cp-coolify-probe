/**
 * 时钟偏差测试（C-21）。
 */
import { describe, expect, it } from "bun:test";

import { MAX_CLOCK_SKEW_MS, checkClockSkew, parseClientTimestamp } from "./clock";

/** 固定服务端时间 */
const NOW = 1_763_000_000_000;

describe("偏差判定", () => {
  it("零偏差正常", () => {
    expect(checkClockSkew(NOW, NOW)).toEqual({ ok: true, skewSeconds: 0 });
  });

  it("边界值 300s 在容忍范围内，301s 仅标记 ok=false（不拒绝）", () => {
    expect(checkClockSkew(NOW - MAX_CLOCK_SKEW_MS, NOW)).toEqual({ ok: true, skewSeconds: 300 });
    expect(checkClockSkew(NOW - 301_000, NOW).ok).toBe(false);
    expect(checkClockSkew(NOW + 301_000, NOW).ok).toBe(false);
  });

  it("skewSeconds 取「服务端 − 本机」：本机慢为正、本机快为负（APP clockSkewSeconds 同向）", () => {
    expect(checkClockSkew(NOW - 360_000, NOW).skewSeconds).toBe(360);
    expect(checkClockSkew(NOW + 90_000, NOW).skewSeconds).toBe(-90);
  });
});

describe("头解析", () => {
  it("接受毫秒整数与 RFC 3339", () => {
    expect(parseClientTimestamp("1763000000000")).toBe(NOW);
    expect(parseClientTimestamp(new Date(NOW).toISOString())).toBe(NOW);
  });

  it("空值与乱码返回 null（调用方按 400 EC-54）", () => {
    expect(parseClientTimestamp(null)).toBeNull();
    expect(parseClientTimestamp("not-a-time")).toBeNull();
    expect(parseClientTimestamp("")).toBeNull();
  });

  it("带前后空白的整数仍可解析", () => {
    expect(parseClientTimestamp(" 1763000000000 ")).toBe(NOW);
  });
});
