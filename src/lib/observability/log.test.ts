/**
 * 日志出口测试。
 *
 * 用户故事（#90 配套）：Action 内不直接写 console 副作用；warn 按 LOG_LEVEL
 * 门控（默认 info 可见，error 级别抑制），payload 原样透传。
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

describe("logWarn", () => {
  const originalLevel = process.env.LOG_LEVEL;
  const originalWarn = console.warn;
  const warnCalls: unknown[][] = [];

  beforeEach(() => {
    warnCalls.length = 0;
    console.warn = (...args: unknown[]) => warnCalls.push(args);
  });

  afterEach(() => {
    console.warn = originalWarn;
    if (originalLevel === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = originalLevel;
  });

  it("默认 LOG_LEVEL（info）下输出 scope 与消息", async () => {
    delete process.env.LOG_LEVEL;
    const { logWarn } = await import("./log");
    logWarn("uploads", "旧头像清理检查失败", { userId: "u1" });
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]?.[0]).toBe("[uploads] 旧头像清理检查失败");
    expect(warnCalls[0]?.[1]).toEqual({ userId: "u1" });
  });

  it("LOG_LEVEL=error 时抑制 warn", async () => {
    process.env.LOG_LEVEL = "error";
    const { logWarn } = await import("./log");
    logWarn("uploads", "不应出现");
    expect(warnCalls).toHaveLength(0);
  });
});
