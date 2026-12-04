/**
 * 存储配置缓存测试（issue #179）：TTL、并发去重、显式失效、错误不缓存。
 */
import { afterAll, beforeEach, describe, expect, it, mock, setSystemTime } from "bun:test";

import type { StorageRoutingConfig } from "./config";

const NOW = new Date("2026-11-27T00:00:00Z");

const snapshot: StorageRoutingConfig = {
  masterEnabled: true,
  routes: { avatar: "b1" },
  backends: [
    {
      id: "b1",
      name: "COS",
      provider: "tencent-cos",
      endpoint: "https://bkt-1.cos.ap-chengdu.myqcloud.com",
      region: "ap-chengdu",
      bucket: "bkt-1",
      publicBaseUrl: null,
      addressing: "virtual-hosted",
      enabled: true,
      updatedAt: NOW.toISOString(),
    },
  ],
};

const dalLoader = mock(async () => snapshot);
mock.module("@/data/storage-routing", () => ({ loadStorageRoutingConfig: dalLoader }));

const { invalidateStorageConfigCache, loadStorageConfig, STORAGE_CONFIG_TTL_MS } = await import("./config");

beforeEach(() => {
  invalidateStorageConfigCache();
  dalLoader.mockClear();
  setSystemTime(NOW);
});

afterAll(() => {
  setSystemTime();
});

describe("loadStorageConfig", () => {
  it("默认 loader 读取 DAL，并在 TTL 内复用缓存", async () => {
    await expect(loadStorageConfig()).resolves.toEqual(snapshot);
    await expect(loadStorageConfig()).resolves.toEqual(snapshot);
    expect(dalLoader).toHaveBeenCalledTimes(1);
  });

  it("TTL 过期后重新加载", async () => {
    await loadStorageConfig();
    setSystemTime(new Date(NOW.getTime() + STORAGE_CONFIG_TTL_MS + 1));
    await loadStorageConfig();
    expect(dalLoader).toHaveBeenCalledTimes(2);
  });

  it("显式失效后立即重新加载", async () => {
    await loadStorageConfig();
    invalidateStorageConfigCache();
    await loadStorageConfig();
    expect(dalLoader).toHaveBeenCalledTimes(2);
  });

  it("并发调用去重（同一时刻只发一次查询）", async () => {
    const [a, b] = await Promise.all([loadStorageConfig(), loadStorageConfig()]);
    expect(a).toBe(b);
    expect(dalLoader).toHaveBeenCalledTimes(1);
  });

  it("loader 抛错不写入缓存（下次调用重试）", async () => {
    const loader = mock(async (): Promise<StorageRoutingConfig> => {
      throw new Error("db down");
    });
    await expect(loadStorageConfig(loader)).rejects.toThrow("db down");
    await expect(loadStorageConfig(loader)).rejects.toThrow("db down");
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("同一 loader 引用共享缓存；不同引用互不影响", async () => {
    const loaderA = mock(async () => snapshot);
    const loaderB = mock(async () => ({ ...snapshot, masterEnabled: false }));
    await loadStorageConfig(loaderA);
    await loadStorageConfig(loaderA);
    await loadStorageConfig(loaderB);
    expect(loaderA).toHaveBeenCalledTimes(1);
    expect(loaderB).toHaveBeenCalledTimes(1);
  });
});
