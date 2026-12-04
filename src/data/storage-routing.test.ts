/**
 * 存储路由 DAL 测试：scope 绑定、总开关、路由快照。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const select = mock();
const insert = mock();
const deleteMock = mock();
const transaction = mock();
mock.module("@/db", () => ({ db: { select, insert, delete: deleteMock, transaction } }));

const getSetting = mock(async (): Promise<string | null> => null);
const updateSettings = mock(async () => 1);
mock.module("@/data/system-settings", () => ({ getSetting, updateSettings }));

const invalidate = mock(() => undefined);
mock.module("@/lib/storage/config", () => ({ invalidateStorageConfigCache: invalidate }));

const {
  getStorageMasterEnabled,
  getStorageScopeRoutes,
  loadStorageRoutingConfig,
  setStorageMasterEnabled,
  setStorageScopeRoute,
  setStorageScopeRoutes,
} = await import("./storage-routing");

const NOW = new Date("2026-11-27T00:00:00Z");

/** 后端 DTO 投影行（routing 快照只读非密钥列） */
const dtoRow = {
  id: "b1",
  name: "COS 主桶",
  provider: "tencent-cos" as const,
  endpoint: "https://bkt-1.cos.ap-chengdu.myqcloud.com",
  region: "ap-chengdu",
  bucket: "bkt-1",
  accessKeyId: "ak-live",
  publicBaseUrl: null,
  addressing: "auto" as const,
  enabled: true,
  lastTestStatus: null,
  lastTestMessage: null,
  lastTestedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  secretLength: "cipher",
};

beforeEach(() => {
  select.mockReset();
  insert.mockReset();
  deleteMock.mockReset();
  transaction.mockReset();
  getSetting.mockReset();
  getSetting.mockResolvedValue(null);
  updateSettings.mockReset();
  updateSettings.mockResolvedValue(1);
  invalidate.mockClear();
});

describe("scope 路由", () => {
  it("读取时补全 4 个 scope（未绑定为 null）", async () => {
    select.mockReturnValue({ from: async () => [{ scope: "avatar", backendId: "b1" }] });
    const routes = await getStorageScopeRoutes();
    expect(routes).toEqual({
      "site-logo": null,
      avatar: "b1",
      document: null,
      diagnostics: null,
    });
  });

  it("null 解除绑定 → delete", async () => {
    const where = mock(async () => undefined);
    deleteMock.mockReturnValue({ where });
    await setStorageScopeRoute("document", null);
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("绑定 → upsert（onConflictDoUpdate）", async () => {
    const onConflictDoUpdate = mock(async () => undefined);
    const values = mock(() => ({ onConflictDoUpdate }));
    insert.mockReturnValue({ values });
    await setStorageScopeRoute("diagnostics", "b1");
    expect(values.mock.calls[0]?.[0]).toMatchObject({ scope: "diagnostics", backendId: "b1" });
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("批量写入在单事务内完成（绑定 + 解绑）", async () => {
    const txOnConflict = mock(async () => undefined);
    const txValues = mock(() => ({ onConflictDoUpdate: txOnConflict }));
    const txInsert = mock(() => ({ values: txValues }));
    const txDeleteWhere = mock(async () => undefined);
    const txDelete = mock(() => ({ where: txDeleteWhere }));
    transaction.mockImplementationOnce(async (fn: (tx: unknown) => Promise<void>) =>
      fn({ insert: txInsert, delete: txDelete }),
    );

    await setStorageScopeRoutes([
      { scope: "avatar", backendId: "b1" },
      { scope: "document", backendId: null },
    ]);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txValues).toHaveBeenCalledWith(expect.objectContaining({ scope: "avatar", backendId: "b1" }));
    expect(txDeleteWhere).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("白名单外 scope → STORAGE_CONFIG_INVALID", async () => {
    await expect(setStorageScopeRoute("org-logo" as never, "b1")).rejects.toThrow(/STORAGE_CONFIG_INVALID/);
  });
});

describe("总开关", () => {
  it("仅字符串 true 视为开启", async () => {
    getSetting.mockResolvedValueOnce("true");
    await expect(getStorageMasterEnabled()).resolves.toBe(true);
    getSetting.mockResolvedValueOnce("false");
    await expect(getStorageMasterEnabled()).resolves.toBe(false);
    getSetting.mockResolvedValueOnce(null);
    await expect(getStorageMasterEnabled()).resolves.toBe(false);
  });

  it("写入 true/false 并失效缓存", async () => {
    await setStorageMasterEnabled(true, "admin-1");
    expect(updateSettings).toHaveBeenCalledWith({ "storage.enabled": "true" }, "admin-1");
    await setStorageMasterEnabled(false);
    expect(updateSettings).toHaveBeenCalledWith({ "storage.enabled": "false" }, undefined);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
});

describe("loadStorageRoutingConfig", () => {
  it("合并开关/路由/后端并映射 updatedAt（无密文）", async () => {
    getSetting.mockResolvedValue("true");
    const routesFrom = mock(async () => [{ scope: "avatar", backendId: "b1" }]);
    const orderBy = mock(async () => [dtoRow]);
    select.mockReturnValueOnce({ from: routesFrom });
    select.mockReturnValueOnce({ from: () => ({ orderBy }) });

    const config = await loadStorageRoutingConfig();
    expect(config.masterEnabled).toBe(true);
    expect(config.routes).toEqual({ avatar: "b1" });
    expect(config.backends[0]).toMatchObject({
      id: "b1",
      updatedAt: NOW.toISOString(),
      provider: "tencent-cos",
    });
    expect(config.backends[0]).not.toHaveProperty("secretEncrypted");
  });
});
