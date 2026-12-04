/**
 * runtime 单测（issue #110 / #179）：store 惰性单例 + storage 每次重解析。
 * mock @/db 隔离真实连接；globalThis 缓存复位在 beforeEach/afterEach 处理。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import type * as RealRuntime from "./runtime";

mock.module("server-only", () => ({}));

const fakeDb = { __fake: "rule-data-runtime-test" };
mock.module("@/db", () => ({ db: fakeDb }));

const globalForRuleData = globalThis as unknown as {
  __ruleDataStore?: unknown;
};

beforeEach(() => {
  delete globalForRuleData.__ruleDataStore;
});

afterEach(() => {
  delete globalForRuleData.__ruleDataStore;
});

// mock.module 必须先于被测模块执行（bun:test 装配顺序）——静态 import 无法满足。
// `?real` 查询串绕过 bun 非 --isolate 模式下其他测试文件对 "./runtime" 的全局
// mock 泄漏（bun 以解析路径为模块键，查询串视为不同实例）。
const { getRuleDataRuntime } = (await import("./runtime?real")) as typeof RealRuntime;

describe("getRuleDataRuntime（store 单例 + storage 重解析）", () => {
  it("两次调用复用 store，但每次返回新的 runtime 包装", async () => {
    const first = await getRuleDataRuntime();
    const second = await getRuleDataRuntime();
    expect(second.store).toBe(first.store);
    expect(second).not.toBe(first);
    expect(first.storage).toBeDefined();
  });

  it("缓存复位后重建 store（dev Turbopack 重求值语义）", async () => {
    const first = await getRuleDataRuntime();
    delete globalForRuleData.__ruleDataStore;
    const second = await getRuleDataRuntime();
    expect(second.store).not.toBe(first.store);
  });

  it("DB 不可用 → storage 回落 local 驱动（不永久缓存旧驱动）", async () => {
    const runtime = await getRuleDataRuntime();
    expect(runtime.storage.name).toBe("local");
  });
});
