/**
 * 对象读取单测（诊断包核验用）。
 *
 * 两条路径都要锁住：驱动自带 `readObject`（local）直接读；否则用短期预签名 GET
 * 回源（s3），`404` 视为对象不存在、其它非 2xx 视为核验失败（必须抛出，不能当成「不存在」）。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { readStoredObject } from "./object-read";
import type { StorageDriver } from "./types";

/** 原 fetch（用完还原，避免污染其它用例） */
const originalFetch = globalThis.fetch;

/** 仅含读取能力的驱动替身 */
function driverWith(overrides: Partial<StorageDriver>): StorageDriver {
  return {
    presignGet: () => "https://storage.test/signed",
    alreadyExists: async () => true,
    putObject: async () => undefined,
    deleteObject: async () => undefined,
    headObject: async () => null,
    ...overrides,
  } as unknown as StorageDriver;
}

/** 换取响应替身 */
function respondWith(status: number, body = new Uint8Array([1, 2, 3])): typeof fetch {
  return (async () => ({
    status,
    ok: status >= 200 && status < 300,
    arrayBuffer: async () => body.buffer,
  })) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("readStoredObject", () => {
  it("驱动自带 readObject 时直接读（local）", async () => {
    const bytes = new Uint8Array([9, 9]);
    const driver = driverWith({ readObject: async () => bytes });
    expect(await readStoredObject(driver, "diagnostics/d/x.zip")).toBe(bytes);
  });

  it("readObject 返回 null 时视为不存在", async () => {
    const driver = driverWith({ readObject: async () => null });
    expect(await readStoredObject(driver, "diagnostics/d/x.zip")).toBeNull();
  });

  it("无 readObject 时用预签名 GET 回源", async () => {
    globalThis.fetch = respondWith(200, new Uint8Array([4, 5, 6]));
    const driver = driverWith({});
    const bytes = await readStoredObject(driver, "diagnostics/d/x.zip");
    expect(Array.from(bytes ?? [])).toEqual([4, 5, 6]);
  });

  it("404 → null（对象未上传）", async () => {
    globalThis.fetch = respondWith(404);
    expect(await readStoredObject(driverWith({}), "diagnostics/d/x.zip")).toBeNull();
  });

  it("5xx → 抛错（核验失败不得当成不存在）", async () => {
    globalThis.fetch = respondWith(503);
    await expect(readStoredObject(driverWith({}), "diagnostics/d/x.zip")).rejects.toThrow(/HTTP 503/);
  });
});
