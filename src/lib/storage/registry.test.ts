/**
 * 存储注册表测试（issue #179：DB 路由）。
 *
 * 覆盖：scope 目录契约、总开关/未绑定/DB 不可用回落 local、绑定后端构造驱动、
 * 后端缺失/停用/解密失败 fail-closed、配置与驱动缓存失效、publicBase 汇总。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { StorageBackendConfig, StorageBackendRuntimeConfig, StorageRoutingConfig } from "./config";
import {
  assertScopeEnabled,
  getConfiguredPublicBases,
  getScopeDef,
  invalidateStorageConfigCache,
  isScopePubliclyReadable,
  resolveScopeDriver,
  resolveScopeByObjectKey,
  SCOPE_CATALOG,
} from "./registry";

const SECRET = ["sk", "fixture"].join("");
const UPDATED_AT = "2026-11-27T00:00:00.000Z";

/** 后端配置（无密钥） */
function backend(overrides: Partial<StorageBackendConfig> = {}): StorageBackendConfig {
  return {
    id: "b1",
    name: "COS 主桶",
    provider: "tencent-cos",
    endpoint: "https://bkt-1.cos.ap-chengdu.myqcloud.com",
    region: "ap-chengdu",
    bucket: "bkt-1",
    publicBaseUrl: "https://cdn.example.com",
    addressing: "virtual-hosted",
    enabled: true,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

/** 运行时配置（含密钥） */
function connection(overrides: Partial<StorageBackendRuntimeConfig> = {}): StorageBackendRuntimeConfig {
  return {
    id: "b1",
    provider: "tencent-cos",
    endpoint: "https://bkt-1.cos.ap-chengdu.myqcloud.com",
    region: "ap-chengdu",
    bucket: "bkt-1",
    accessKeyId: "ak-fixture",
    secretAccessKey: SECRET,
    publicBaseUrl: "https://cdn.example.com",
    addressing: "virtual-hosted",
    ...overrides,
  };
}

/** 路由快照 */
function snapshot(overrides: Partial<StorageRoutingConfig> = {}): StorageRoutingConfig {
  return {
    masterEnabled: true,
    routes: { avatar: "b1" },
    backends: [backend()],
    ...overrides,
  };
}

beforeEach(() => {
  invalidateStorageConfigCache();
});

describe("scope 目录", () => {
  it("avatar 声明图片白名单与 5MB 上限", () => {
    const def = getScopeDef("avatar");
    expect(def.mimeTypes).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(def.maxBytes).toBe(5 * 1024 * 1024);
    expect(def.pathTemplate).toBe("avatars/{ownerId}");
  });

  it("P2 scope 已声明但未启用", () => {
    expect(Object.keys(SCOPE_CATALOG)).toContain("document");
    expect(() => assertScopeEnabled("document")).toThrow("未启用");
    expect(() => assertScopeEnabled("avatar")).not.toThrow();
  });
});

describe("驱动解析（DB 路由）", () => {
  it("总开关关闭 → local", async () => {
    const driver = await resolveScopeDriver("avatar", {
      configLoader: async () => snapshot({ masterEnabled: false }),
      connectionLoader: async () => connection(),
    });
    expect(driver.name).toBe("local");
    expect(driver.publicUrl("avatars/u1/a.webp")).toBe("/api/uploads/avatars/u1/a.webp");
  });

  it("scope 未绑定 → local（使用注入的本地 env）", async () => {
    const driver = await resolveScopeDriver("avatar", {
      env: { STORAGE_LOCAL_PUBLIC_BASE_URL: "https://local.example" },
      configLoader: async () => snapshot({ routes: {} }),
    });
    expect(driver.name).toBe("local");
    expect(driver.publicUrl("avatars/u1/a.webp")).toBe("https://local.example/avatars/u1/a.webp");
  });

  it("DB 不可用 → local（不抛错）", async () => {
    const driver = await resolveScopeDriver("avatar", {
      configLoader: async () => {
        throw new Error("db down");
      },
    });
    expect(driver.name).toBe("local");
  });

  it("绑定后端 → 构造 S3 驱动并使用公开基址", async () => {
    const driver = await resolveScopeDriver("avatar", {
      configLoader: async () => snapshot(),
      connectionLoader: async () => connection(),
    });
    expect(driver.name).toBe("b1");
    expect(driver.publicUrl("avatars/u1/a.webp")).toBe("https://cdn.example.com/avatars/u1/a.webp");
  });

  it("绑定后端缺失 → fail-closed（不回落 local）", async () => {
    await expect(
      resolveScopeDriver("avatar", {
        configLoader: async () => snapshot({ backends: [] }),
        connectionLoader: async () => connection(),
      }),
    ).rejects.toThrow(/STORAGE_MISCONFIGURED.*不存在/);
  });

  it("绑定后端已停用 → fail-closed", async () => {
    await expect(
      resolveScopeDriver("avatar", {
        configLoader: async () => snapshot({ backends: [backend({ enabled: false })] }),
        connectionLoader: async () => connection(),
      }),
    ).rejects.toThrow(/已停用/);
  });

  it("运行时配置缺失 → fail-closed", async () => {
    await expect(
      resolveScopeDriver("avatar", {
        configLoader: async () => snapshot(),
        connectionLoader: async () => null,
      }),
    ).rejects.toThrow(/配置缺失/);
  });

  it("解密失败（connectionLoader 抛错）→ fail-closed", async () => {
    await expect(
      resolveScopeDriver("avatar", {
        configLoader: async () => snapshot(),
        connectionLoader: async () => {
          throw new Error("STORAGE_SECRET_DECRYPT_FAILED");
        },
      }),
    ).rejects.toThrow("STORAGE_SECRET_DECRYPT_FAILED");
  });
});

describe("缓存与失效", () => {
  it("同一配置快照与版本 → 复用驱动实例", async () => {
    const connectionLoader = mock(async () => connection());
    const loader = async () => snapshot();
    const first = await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader });
    const second = await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader });
    expect(second).toBe(first);
    expect(connectionLoader).toHaveBeenCalledTimes(1);
  });

  it("配置版本变化 → 重建驱动（不永久持有旧驱动）", async () => {
    const connectionLoader = mock(async () => connection());
    let current = snapshot();
    const loader = async () => current;
    const first = await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader });

    current = snapshot({ backends: [backend({ updatedAt: "2026-11-28T00:00:00.000Z" })] });
    invalidateStorageConfigCache();
    const second = await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader });

    expect(second).not.toBe(first);
    expect(connectionLoader).toHaveBeenCalledTimes(2);
  });

  it("显式失效后重新读取配置快照", async () => {
    let calls = 0;
    const loader = async () => {
      calls += 1;
      return snapshot();
    };
    await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader: async () => connection() });
    await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader: async () => connection() });
    expect(calls).toBe(1);
    invalidateStorageConfigCache();
    await resolveScopeDriver("avatar", { configLoader: loader, connectionLoader: async () => connection() });
    expect(calls).toBe(2);
  });
});

describe("getConfiguredPublicBases", () => {
  it("local 首位 + 全部后端公开基址去重", async () => {
    const bases = await getConfiguredPublicBases({
      env: { STORAGE_LOCAL_PUBLIC_BASE_URL: "/api/uploads" },
      configLoader: async () =>
        snapshot({
          backends: [
            backend(),
            backend({ id: "b2", publicBaseUrl: "https://cdn.example.com/" }),
            backend({
              id: "b3",
              publicBaseUrl: null,
              provider: "s3-compatible",
              endpoint: "http://127.0.0.1:9000",
              addressing: "path",
              bucket: "bkt-3",
            }),
          ],
        }),
    });
    expect(bases).toEqual(["/api/uploads", "https://cdn.example.com", "http://127.0.0.1:9000/bkt-3"]);
  });

  it("DB 不可用 → 仅 local（不阻断旧对象清理）", async () => {
    const bases = await getConfiguredPublicBases({
      configLoader: async () => {
        throw new Error("db down");
      },
    });
    expect(bases).toEqual(["/api/uploads"]);
  });

  it("历史脏配置被跳过，不影响其他基址", async () => {
    const bases = await getConfiguredPublicBases({
      configLoader: async () =>
        snapshot({
          backends: [backend({ id: "bad", publicBaseUrl: null, bucket: "", provider: "tencent-cos" }), backend()],
        }),
    });
    expect(bases).toEqual(["/api/uploads", "https://cdn.example.com"]);
  });
});

describe("键 → scope 反查（A-26）", () => {
  it("{ownerId} 占位模板命中属主段", () => {
    expect(resolveScopeByObjectKey("avatars/u1/x.png")?.id).toBe("avatar");
    expect(resolveScopeByObjectKey("orgs/o9/logo.png")?.id).toBe("org-logo");
    expect(resolveScopeByObjectKey("docs/u7/a.pdf")?.id).toBe("document");
    // 历史规则数据对象键仍归属 document scope
    expect(resolveScopeByObjectKey("rule-data/u7/f/v1.jsonl")?.id).toBe("document");
  });

  it("静态模板按键前导段命中（深层文件仍归该 scope）", () => {
    expect(resolveScopeByObjectKey("content/banner/x.png")?.id).toBe("content-banner");
    expect(resolveScopeByObjectKey("content/rich/y.webp")?.id).toBe("content-rich-text");
  });

  it("未登记前缀 / 段数不足模板返回 null", () => {
    expect(resolveScopeByObjectKey("misc/u1/x.png")).toBeNull();
    expect(resolveScopeByObjectKey("avatarsx/u1/x.png")).toBeNull();
    expect(resolveScopeByObjectKey("avatars")).toBeNull();
  });

  it("畸形键不抛错：空键/空段/穿越段返回 null 或按段匹配", () => {
    expect(resolveScopeByObjectKey("")).toBeNull();
    expect(resolveScopeByObjectKey("avatars//x.png")).toBeNull();
    expect(resolveScopeByObjectKey("../x/y.png")).toBeNull();
  });

  it("isScopePubliclyReadable 仅在 access=public 为真", () => {
    expect(isScopePubliclyReadable(getScopeDef("avatar"))).toBe(true);
    expect(isScopePubliclyReadable(getScopeDef("org-logo"))).toBe(true);
    expect(isScopePubliclyReadable(getScopeDef("document"))).toBe(false);
  });
});
