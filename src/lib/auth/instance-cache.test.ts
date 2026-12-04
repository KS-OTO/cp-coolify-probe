/**
 * 全局原子 Promise 缓存测试（RED-4）
 *
 * 用户故事：作为开发者，我希望 auth 实例/oauth_providers 加载采用原子
 * Promise 缓存，消除并发竞态与重复查询+解密（ARCH-3），使同一求值上下文内
 * 查询次数 ≤ 1。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { clearGlobalPromiseCache, getOrCreateGlobalPromise } from "./instance-cache";

beforeEach(() => {
  clearGlobalPromiseCache();
});

describe("getOrCreateGlobalPromise（原子 Promise 缓存）", () => {
  it("首次调用执行工厂并缓存", async () => {
    const factory = mock(async () => "value");
    const p1 = getOrCreateGlobalPromise("__testKey", factory);
    expect(await p1).toBe("value");
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("再次调用返回同一 Promise（工厂不重复执行）", async () => {
    const factory = mock(async () => "value");
    const p1 = getOrCreateGlobalPromise("__testKey", factory);
    const p2 = getOrCreateGlobalPromise("__testKey", factory);
    expect(p1).toBe(p2);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("并发调用共享同一次构建（查询/解密 ≤ 1）", async () => {
    const factory = mock(async () => "value");
    const results = await Promise.all([
      getOrCreateGlobalPromise("__testKey", factory),
      getOrCreateGlobalPromise("__testKey", factory),
      getOrCreateGlobalPromise("__testKey", factory),
    ]);
    expect(results).toEqual(["value", "value", "value"]);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("工厂异步期间并发调用不重复执行（Promise 同步回填）", async () => {
    let resolveFactory: ((v: string) => void) | null = null;
    const factory = mock(
      () =>
        new Promise<string>((resolve) => {
          resolveFactory = resolve;
        }),
    );
    const p1 = getOrCreateGlobalPromise("__testKey", factory);
    const p2 = getOrCreateGlobalPromise("__testKey", factory);
    expect(factory).toHaveBeenCalledTimes(1);
    resolveFactory?.("done");
    expect(await Promise.all([p1, p2])).toEqual(["done", "done"]);
  });

  it("不同 key 互不影响", async () => {
    const factoryA = mock(async () => "a");
    const factoryB = mock(async () => "b");
    await getOrCreateGlobalPromise("__keyA", factoryA);
    await getOrCreateGlobalPromise("__keyB", factoryB);
    expect(factoryA).toHaveBeenCalledTimes(1);
    expect(factoryB).toHaveBeenCalledTimes(1);
  });

  it("无参清理只删 Promise 槽，不误删非 Promise 全局认证状态", () => {
    // 注入私有槽：globalThis 在多文件共享进程里会被其他用例改写，断言不稳定
    const slot: Record<string, unknown> = {
      __authDeliveryProbe: { value: true },
      __unresolvedRateLimitIpCount: 42,
      __somePromise: Promise.resolve("v"),
    };
    clearGlobalPromiseCache(undefined, slot);
    expect(slot.__authDeliveryProbe).toEqual({ value: true });
    expect(slot.__unresolvedRateLimitIpCount).toBe(42);
    expect(slot.__somePromise).toBeUndefined();
  });

  it("clearGlobalPromiseCache 后重新构建", async () => {
    const factory = mock(async () => "value");
    await getOrCreateGlobalPromise("__testKey", factory);
    clearGlobalPromiseCache("__testKey");
    await getOrCreateGlobalPromise("__testKey", factory);
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
