/**
 * 用户注销对象清理（A-26/W7 钩子契约）单测。
 *
 * 覆盖：local 驱动归属前缀删除、递归计数、ENOENT 容忍、非 local 驱动跳过告警、
 * 单 scope 未配置跳过、非法 userId 拒绝。
 */
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { createLocalDriver } from "@/lib/storage/drivers/local";
import { SCOPE_CATALOG as realScopeCatalog } from "@/lib/storage/registry";

const mockResolveDriver = mock();

/** 非 local 驱动替身（无对象枚举接口，清理应跳过） */
const fakeDriver = {
  name: "fake",
  putObject: async () => {},
  deleteObject: async () => {},
  publicUrl: (key: string) => `/api/uploads/${key}`,
  presignGet: () => {
    throw new Error("not supported");
  },
};

mock.module("@/lib/storage/registry", () => ({
  SCOPE_CATALOG: realScopeCatalog,
  resolveScopeDriver: (...args: unknown[]) => mockResolveDriver(...args),
}));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { purgeUserStorageObjects, purgeUserStorageObjectsObserved } = await import("./purge");

const purgeRoot = mkdtempSync(join(tmpdir(), "cp-uploads-purge-"));

/** 在 purge 根下种一个用户的全部归属对象（avatars×2 + docs×1 + orgs×1） */
function seedUserTree(userId: string): void {
  const files: [string, string][] = [
    ["avatars", "a.png"],
    ["avatars", "b.webp"],
    ["docs", "c.pdf"],
    ["orgs", "logo.png"],
  ];
  for (const [dir, name] of files) {
    mkdirSync(join(purgeRoot, dir, userId), { recursive: true });
    writeFileSync(join(purgeRoot, dir, userId, name), "x");
  }
}

/** 捕获 console.warn 文本执行 fn，返回告警首参列表 */
async function captureWarnings(fn: () => Promise<void>): Promise<string[]> {
  const warnCalls: string[] = [];
  const originalWarn = console.warn;
  console.warn = (message: unknown) => void warnCalls.push(String(message));
  try {
    await fn();
  } finally {
    console.warn = originalWarn;
  }
  return warnCalls;
}

describe("用户对象清理 purge（A-26/W7 钩子契约）", () => {
  beforeEach(() => {
    process.env.STORAGE_LOCAL_ROOT = purgeRoot;
    mockResolveDriver.mockClear();
    mockResolveDriver.mockImplementation(() => createLocalDriver({ STORAGE_LOCAL_ROOT: purgeRoot }));
  });

  it("local 驱动：删除全部归属前缀目录树并返回文件数，他人/共享区不受影响", async () => {
    seedUserTree("u1");
    seedUserTree("u2");
    mkdirSync(join(purgeRoot, "content", "banner"), { recursive: true });
    writeFileSync(join(purgeRoot, "content", "banner", "shared.png"), "x");
    expect(await purgeUserStorageObjects("u1")).toEqual({ deleted: 4 });
    expect([
      existsSync(join(purgeRoot, "avatars", "u1")),
      existsSync(join(purgeRoot, "docs", "u1")),
      existsSync(join(purgeRoot, "orgs", "u1")),
    ]).toEqual([false, false, false]);
    expect([
      existsSync(join(purgeRoot, "avatars", "u2", "a.png")),
      existsSync(join(purgeRoot, "content", "banner", "shared.png")),
    ]).toEqual([true, true]);
  });

  it("递归子目录文件计入删除数", async () => {
    mkdirSync(join(purgeRoot, "avatars", "u5", "sub"), { recursive: true });
    writeFileSync(join(purgeRoot, "avatars", "u5", "sub", "nested.png"), "x");
    expect(await purgeUserStorageObjects("u5")).toEqual({ deleted: 1 });
  });

  it("历史 rule-data 前缀归属旧键一并清理（document scope 别名）", async () => {
    mkdirSync(join(purgeRoot, "rule-data", "u7"), { recursive: true });
    writeFileSync(join(purgeRoot, "rule-data", "u7", "v1.jsonl"), "x");
    expect(await purgeUserStorageObjects("u7")).toEqual({ deleted: 1 });
    expect(existsSync(join(purgeRoot, "rule-data", "u7"))).toBe(false);
  });

  it("目录不存在（ENOENT）视为成功 → deleted 0", async () => {
    expect(await purgeUserStorageObjects("ghost-user")).toEqual({ deleted: 0 });
  });

  it("归属前缀路径被文件占位（readdir 非 ENOENT 异常）→ 上抛拒绝，绝不静默", async () => {
    mkdirSync(join(purgeRoot, "avatars"), { recursive: true });
    writeFileSync(join(purgeRoot, "avatars", "u8"), "collider");
    await expect(purgeUserStorageObjects("u8")).rejects.toThrow();
  });

  it("非 local 驱动：跳过并告警（远端无枚举接口，平台生命周期兜底）", async () => {
    seedUserTree("u3");
    mockResolveDriver.mockImplementation(() => fakeDriver);
    const warnings = await captureWarnings(async () => {
      expect(await purgeUserStorageObjects("u3")).toEqual({ deleted: 0 });
    });
    expect(warnings.some((m) => m.includes("[uploads] purge"))).toBe(true);
    expect(existsSync(join(purgeRoot, "avatars", "u3"))).toBe(true);
  });

  it("单 scope 驱动未配置 → 告警跳过该 scope，其余照常清理", async () => {
    seedUserTree("u4");
    mockResolveDriver.mockImplementation((scopeId: unknown) => {
      if (scopeId === "document") throw new Error("STORAGE_MISCONFIGURED：驱动缺失");
      return createLocalDriver({ STORAGE_LOCAL_ROOT: purgeRoot });
    });
    const warnings = await captureWarnings(async () => {
      expect(await purgeUserStorageObjects("u4")).toEqual({ deleted: 3 });
    });
    expect(warnings.some((m) => m.includes("[uploads] purge"))).toBe(true);
    expect([existsSync(join(purgeRoot, "docs", "u4", "c.pdf")), existsSync(join(purgeRoot, "avatars", "u4"))]).toEqual([
      true,
      false,
    ]);
  });

  it("管理端包装函数吞掉异常并告警（不阻断账号删除）", async () => {
    const warnings = await captureWarnings(async () => {
      await expect(purgeUserStorageObjectsObserved("../bad")).resolves.toBeUndefined();
    });
    expect(warnings.some((m) => m.includes("管理端删除用户后清理对象失败"))).toBe(true);
  });

  it("非法 userId（穿越/空/多段）→ 抛错拒绝，绝不删盘", async () => {
    seedUserTree("u6");
    for (const bad of ["../..", "", "a/b"]) {
      await expect(purgeUserStorageObjects(bad)).rejects.toThrow(/非法用户 ID/);
    }
    expect(existsSync(join(purgeRoot, "avatars", "u6"))).toBe(true);
  });
});
