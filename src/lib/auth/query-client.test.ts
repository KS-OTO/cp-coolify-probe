/// <reference lib="dom" />

import { QueryClient } from "@tanstack/react-query";

/**
 * getQueryClient 测试（A-80：每请求一个 QueryClient 并跨 layout/page 复用）。
 *
 * 行为契约：
 * - Server 环境（无 window）：经 `React.cache` 请求作用域去重——**同一请求内
 *   多次调用返回同一实例**（layout/page/AuthDataProvider 共享，官方 per-request
 *   形态）。React 的 cache 在无请求作用域时透传执行（安全降级：宁可多建新
 *   实例，绝不跨请求共享）——跨请求隔离由 React 保证，此处以 mock 的请求
 *   作用域断言「复用同一实例」语义
 * - Browser 环境（bun test 默认提供 window）：进程内单例（跨导航缓存一致）
 * - 默认 staleTime 30min（体验审查 2026-08；A-43 后刷新由 focus/visibility
 *   事件与登出驱动，不再按导航无条件 invalidate）
 */
import { describe, expect, it, mock } from "bun:test";

// 模拟 React 请求作用域：cache(fn) 返回「每作用域一次求值」的包装
mock.module("react", () => ({
  cache: <T>(fn: (...args: never[]) => T) => {
    const memo: { value?: T; set: boolean } = { set: false };
    return (...args: never[]): T => {
      if (!memo.set) {
        memo.value = fn(...args);
        memo.set = true;
      }
      // 编译器无法收窄 memo.set 与 value 的关系（进程内值，语义已由 set 锁定）
      return memo.value as T;
    };
  },
}));

const { getQueryClient } = await import("./query-client");

describe("getQueryClient", () => {
  it("Server 环境（无 window）：请求内多次调用返回同一实例（A-80）", () => {
    const hadWindow = Reflect.has(globalThis, "window");
    const prevWindow = hadWindow ? Reflect.getOwnPropertyDescriptor(globalThis, "window") : undefined;
    Reflect.deleteProperty(globalThis, "window");
    try {
      const a = getQueryClient();
      const b = getQueryClient();
      expect(a).toBeInstanceOf(QueryClient);
      expect(a).toBe(b);
    } finally {
      if (prevWindow) Object.defineProperty(globalThis, "window", prevWindow);
    }
  });

  it("Browser 环境（window 存在）返回进程内单例", () => {
    const a = getQueryClient();
    const b = getQueryClient();
    expect(a).toBeInstanceOf(QueryClient);
    expect(a).toBe(b);
  });

  it("默认 staleTime 为 30 分钟（会话级窗口）", () => {
    const client = getQueryClient();
    const defaults = client.getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(30 * 60_000);
  });

  it("mock 的 cache 接缝本身可辨识（防 mock 失效导致假绿）", async () => {
    let calls = 0;
    const { cache: reactCache } = await import("react");
    const wrapped = reactCache(() => {
      calls += 1;
      return calls;
    });
    wrapped();
    wrapped();
    expect(calls).toBe(1);
  });
});
