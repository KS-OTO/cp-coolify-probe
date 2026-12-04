/**
 * 本地文件存储驱动测试（真实临时目录读写，无 mock）。
 *
 * 用户故事（#90 US-4）：零配置本地存储开箱可用；US-6：路径穿越键必须被拒。
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "bun:test";

import { createLocalDriver } from "./local";

const encoder = new TextEncoder();

describe("本地文件存储驱动", () => {
  const root = mkdtempSync(join(tmpdir(), "cp-storage-"));
  const driver = createLocalDriver({ STORAGE_LOCAL_ROOT: root });

  afterEach(() => {
    // 每用例独立的键命名空间，无需清理目录；键冲突由唯一 nanoid 规避
  });

  it("put → read 往返一致，深键自动建目录", async () => {
    const data = encoder.encode("hello-storage");
    await driver.putObject("avatars/u1/roundtrip-a.webp", data, "image/webp");
    const bytes = await driver.readObject!("avatars/u1/roundtrip-a.webp");
    expect(bytes).not.toBeNull();
    expect(Buffer.from(bytes!).toString()).toBe("hello-storage");
  });

  it("publicUrl = /api/uploads 前缀 + 键", () => {
    expect(driver.publicUrl("avatars/u1/a.webp")).toBe("/api/uploads/avatars/u1/a.webp");
  });

  it("delete 后 readObject 返回 null；重复 delete 幂等", async () => {
    const key = "avatars/u1/deleted-b.webp";
    await driver.putObject(key, encoder.encode("bye"), "image/webp");
    await driver.deleteObject(key);
    await expect(driver.readObject!(key)).resolves.toBeNull();
    await expect(driver.deleteObject(key)).resolves.toBeUndefined();
  });

  it("readObject 对不存在的合法键返回 null", async () => {
    await expect(driver.readObject!("avatars/u1/missing-c.webp")).resolves.toBeNull();
  });

  it("路径穿越键在读写时均被拒绝", async () => {
    await expect(driver.readObject!("avatars/u1/../../escape.webp")).rejects.toThrow();
    await expect(driver.putObject("../escape.webp", new Uint8Array(), "image/png")).rejects.toThrow();
  });

  it("presignGet 不支持（公开读语义）", () => {
    expect(() => driver.presignGet("avatars/u1/a.webp", 3600)).toThrow(/公开读/);
  });

  it("presignPost 未实现（直传走本地写盘，无表单直传能力）", () => {
    expect(driver.presignPost).toBeUndefined();
  });
});
