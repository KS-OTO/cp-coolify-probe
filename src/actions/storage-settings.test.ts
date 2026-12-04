/**
 * 对象存储管理 Actions 测试：读取、保存/删除、总开关、路由、连接测试。
 * 密钥不进入响应；错误码稳定。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const backendDto = {
  id: "b1",
  name: "COS",
  provider: "tencent-cos" as const,
  endpoint: "https://b1.cos.ap-chengdu.myqcloud.com",
  region: "ap-chengdu",
  bucket: "b1",
  accessKeyId: "ak",
  publicBaseUrl: "https://cdn.example.com",
  addressing: "virtual-hosted" as const,
  enabled: true,
  publicRead: true,
  lastTestStatus: null,
  lastTestMessage: null,
  lastTestedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  secretConfigured: true,
};

const mockList = mock(async () => [backendDto]);
const mockUpsert = mock(async () => backendDto);
const mockDelete = mock(async () => undefined);
const mockConnection = mock(async () => ({
  id: "b1",
  provider: "tencent-cos" as const,
  endpoint: "",
  region: "ap-chengdu",
  bucket: "b1",
  accessKeyId: "ak",
  secretAccessKey: "sk",
  publicBaseUrl: null,
  addressing: "auto" as const,
  publicRead: true,
}));
const mockRecordTest = mock(async () => undefined);
mock.module("@/data/storage-backends", () => ({
  listStorageBackends: mockList,
  upsertStorageBackend: mockUpsert,
  deleteStorageBackend: mockDelete,
  getStorageBackendConnection: mockConnection,
  recordStorageBackendTestResult: mockRecordTest,
}));

const mockMaster = mock(async () => true);
const mockSetMaster = mock(async () => undefined);
const mockRoutes = mock(async () => ({ avatar: "b1", document: null, diagnostics: null, "site-logo": null }));
const mockSetRoute = mock(async () => undefined);
const mockSetRoutes = mock(async () => undefined);
mock.module("@/data/storage-routing", () => ({
  getStorageMasterEnabled: mockMaster,
  setStorageMasterEnabled: mockSetMaster,
  getStorageScopeRoutes: mockRoutes,
  setStorageScopeRoute: mockSetRoute,
  setStorageScopeRoutes: mockSetRoutes,
}));

const mockGuard = mock(async () => ({
  ok: true,
  session: { user: { id: "admin-1", name: "管理员", email: "a@example.com", role: "admin" } },
  headers: new Headers(),
}));
const mockTwoFactorRequired = mock(async () => false);
const mockUserTwoFactorEnabled = mock(async () => true);
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: mockTwoFactorRequired,
  isUserTwoFactorEnabled: mockUserTwoFactorEnabled,
}));
mock.module("@/lib/auth/admin-action-guard", () => ({ requireSensitiveAdmin: mockGuard }));
const mockSessionGuard = mock(async () => ({
  ok: true,
  session: { user: { id: "admin-1", name: "管理员", email: "a@example.com", role: "admin" } },
}));
mock.module("@/lib/auth/guards", () => ({
  requireAdminWithSession: mockSessionGuard,
}));
mock.module("@/extensions/internal/operation-audit", () => ({ writeOperationAudit: mock(async () => undefined) }));
mock.module("@/data/audit-logs", () => ({ observeAuditWriteFailure: () => undefined }));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const putObject = mock(async () => undefined);
const deleteObject = mock(async () => undefined);
const publicUrl = mock((key: string) => `/api/uploads/${key}`);
const mockCreateDriver = mock(() => ({
  name: "test",
  putObject,
  deleteObject,
  publicUrl,
  presignGet: (key: string) => `https://storage.test/${key}`,
}));
mock.module("@/lib/storage/driver-factory", () => ({
  createStorageDriverFromBackend: mockCreateDriver,
}));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const {
  adminDeleteStorageBackend,
  adminGetStorageSettings,
  adminSaveStorageBackend,
  adminSetStorageMaster,
  adminSetStorageRoute,
  adminSetStorageRoutes,
  adminTestStorageBackend,
} = await import("./storage-settings");

const input = {
  name: "COS",
  provider: "tencent-cos" as const,
  region: "ap-chengdu",
  bucket: "b1",
  accessKeyId: "ak",
  secret: "sk",
  publicBaseUrl: "https://cdn.example.com",
  publicRead: true,
};

beforeEach(() => {
  mockGuard.mockReset();
  mockGuard.mockResolvedValue({
    ok: true,
    session: { user: { id: "admin-1", name: "管理员", email: "a@example.com", role: "admin" } },
    headers: new Headers(),
  });
  mockList.mockReset();
  mockList.mockResolvedValue([backendDto]);
  mockUpsert.mockReset();
  mockUpsert.mockResolvedValue(backendDto);
  mockDelete.mockReset();
  mockDelete.mockResolvedValue(undefined);
  mockConnection.mockReset();
  mockConnection.mockResolvedValue({
    id: "b1",
    provider: "tencent-cos",
    endpoint: "",
    region: "ap-chengdu",
    bucket: "b1",
    accessKeyId: "ak",
    secretAccessKey: "sk",
    publicBaseUrl: null,
    addressing: "auto",
    publicRead: true,
  });
  mockRecordTest.mockReset();
  mockRecordTest.mockResolvedValue(undefined);
  mockSetMaster.mockReset();
  mockSetRoute.mockReset();
  mockTwoFactorRequired.mockReset();
  mockTwoFactorRequired.mockResolvedValue(false);
  mockUserTwoFactorEnabled.mockReset();
  mockUserTwoFactorEnabled.mockResolvedValue(true);
  mockSetRoutes.mockReset();
  putObject.mockReset();
  putObject.mockResolvedValue(undefined);
  deleteObject.mockReset();
  deleteObject.mockResolvedValue(undefined);
  publicUrl.mockReset();
  publicUrl.mockImplementation((key: string) => `/api/uploads/${key}`);
  mockCreateDriver.mockClear();
});

describe("adminGetStorageSettings", () => {
  it("返回总开关/桶/路由，且 DTO 不含密钥", async () => {
    const result = await adminGetStorageSettings();
    expect(result.ok).toBe(true);
    expect(result.data?.masterEnabled).toBe(true);
    expect(result.data?.backends[0]).toMatchObject({ id: "b1", secretConfigured: true });
    expect(JSON.stringify(result.data)).not.toContain("secretEncrypted");
  });

  it("2FA 策略要求但管理员未启用 → canManage=false", async () => {
    mockTwoFactorRequired.mockResolvedValueOnce(true);
    mockUserTwoFactorEnabled.mockResolvedValueOnce(false);
    const result = await adminGetStorageSettings();
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      canManage: false,
      manageDisabledReason: "two-factor",
    });
  });
});

describe("adminSaveStorageBackend", () => {
  it("校验通过后写入并审计", async () => {
    const result = await adminSaveStorageBackend(input);
    expect(result.ok).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ provider: "tencent-cos" }));
  });

  it("空公开基址原样透传（用于清空旧 CDN，而不是保留）", async () => {
    const result = await adminSaveStorageBackend({ ...input, publicBaseUrl: "" });
    expect(result.ok).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ publicBaseUrl: "" }));
  });

  it("停用仍被 scope 引用的桶 → CONFLICT", async () => {
    const result = await adminSaveStorageBackend({ ...input, id: "b1", enabled: false });
    expect(result).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("非法 provider → VALIDATION_ERROR", async () => {
    const result = await adminSaveStorageBackend({ ...input, provider: "nope" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});

describe("adminDeleteStorageBackend", () => {
  it("在用桶 → CONFLICT", async () => {
    mockDelete.mockRejectedValueOnce(new Error("STORAGE_BACKEND_IN_USE"));
    const result = await adminDeleteStorageBackend("b1");
    expect(result).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });
});

describe("master/route", () => {
  it("写入总开关", async () => {
    const result = await adminSetStorageMaster(true);
    expect(result).toEqual({ ok: true, data: { enabled: true } });
    expect(mockSetMaster).toHaveBeenCalledWith(true, "admin-1");
  });

  it("写入 scope 路由", async () => {
    const result = await adminSetStorageRoute({ scope: "avatar", backendId: "b1" });
    expect(result.ok).toBe(true);
    expect(mockSetRoute).toHaveBeenCalledWith("avatar", "b1");
  });

  it("公开 scope 绑定无公开基址的桶 → VALIDATION_ERROR", async () => {
    mockList.mockResolvedValueOnce([{ ...backendDto, publicBaseUrl: null }]);
    const result = await adminSetStorageRoute({ scope: "avatar", backendId: "b1" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(mockSetRoute).not.toHaveBeenCalled();
  });

  it("公开 scope 绑定未开启公开读的桶 → VALIDATION_ERROR 并说明原因", async () => {
    mockList.mockResolvedValueOnce([{ ...backendDto, publicRead: false }]);
    const result = await adminSetStorageRoute({ scope: "avatar", backendId: "b1" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(result.ok === false && result.error.message).toContain("公开读");
    expect(mockSetRoute).not.toHaveBeenCalled();
  });

  it("批量保存：一次守卫 + 一次事务写入全部 scope", async () => {
    mockGuard.mockClear();
    const routes = [
      { scope: "avatar" as const, backendId: "b1" },
      { scope: "document" as const, backendId: null },
      { scope: "diagnostics" as const, backendId: "b1" },
      { scope: "site-logo" as const, backendId: null },
    ];
    const result = await adminSetStorageRoutes(routes);
    expect(result.ok).toBe(true);
    expect(mockSetRoutes).toHaveBeenCalledWith(routes);
    expect(mockGuard).toHaveBeenCalledTimes(1);
  });
});

describe("adminTestStorageBackend", () => {
  it("草稿配置：写入→预签名读→删除，成功后返回 success", async () => {
    globalThis.fetch = mock(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    const result = await adminTestStorageBackend(input);
    expect(result.ok).toBe(true);
    expect(putObject).toHaveBeenCalledTimes(1);
    const key = putObject.mock.calls[0]?.[0] as string;
    // keys.ts 要求 ≥3 段；2 段会被真实驱动拒绝
    expect(key.split("/").length).toBeGreaterThanOrEqual(3);
    // 公开基址已配置时必须实际走 public ACL 写入路径
    expect(putObject.mock.calls[0]?.[3]).toBe("public");
    expect(deleteObject).toHaveBeenCalledTimes(1);
  });

  it("公开 URL 403 → STORAGE_UNAVAILABLE（公开 scope 不能假绿）", async () => {
    publicUrl.mockReturnValueOnce("https://cdn.test/__healthcheck__/probe.txt");
    globalThis.fetch = mock(async (url: string | URL | Request) =>
      String(url).includes("cdn.test") ? { ok: false, status: 403 } : { ok: true, status: 200 },
    ) as unknown as typeof fetch;
    const result = await adminTestStorageBackend(input);
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
    expect(result.error?.message).toContain("公开读取失败");
    expect(result.error?.message).toContain("403");
  });

  it("删除失败 → STORAGE_UNAVAILABLE（不能假绿）", async () => {
    globalThis.fetch = mock(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    deleteObject.mockRejectedValueOnce(new Error("AccessDenied"));
    const result = await adminTestStorageBackend(input);
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
    expect(result.error?.message).toContain("删除失败");
  });

  it("读取失败 → STORAGE_UNAVAILABLE，记录失败状态并清理探针对象", async () => {
    globalThis.fetch = mock(async () => ({ ok: false, status: 403 })) as unknown as typeof fetch;
    const result = await adminTestStorageBackend(input);
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
    expect(mockRecordTest).not.toHaveBeenCalled();
    expect(deleteObject).toHaveBeenCalledTimes(1);
  });
});

describe("storage failure mapping & edge paths", () => {
  it.each([
    ["STORAGE_BACKEND_NOT_FOUND", "NOT_FOUND"],
    ["STORAGE_SECRET_DECRYPT_FAILED：x", "STORAGE_UNAVAILABLE"],
    ["STORAGE_CREDENTIALS_KEY is not set", "STORAGE_UNAVAILABLE"],
    ["boom", "INTERNAL_ERROR"],
  ])("保存错误 %s → %s", async (message, code) => {
    mockUpsert.mockRejectedValueOnce(new Error(message));
    const result = await adminSaveStorageBackend(input);
    expect(result).toMatchObject({ ok: false, error: { code } });
  });

  it("删除：非法 id / 成功 / 一般错误", async () => {
    expect(await adminDeleteStorageBackend("")).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    await expect(adminDeleteStorageBackend("b1")).resolves.toEqual({
      ok: true,
      data: { deleted: true },
    });
    mockDelete.mockRejectedValueOnce(new Error("boom"));
    expect(await adminDeleteStorageBackend("b1")).toMatchObject({
      ok: false,
      error: { code: "INTERNAL_ERROR" },
    });
  });

  it("总开关：非法值 / 成功", async () => {
    expect(await adminSetStorageMaster("yes")).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    await expect(adminSetStorageMaster(true)).resolves.toEqual({
      ok: true,
      data: { enabled: true },
    });
  });

  it("测试连接：非法入参 / 草稿缺密钥 / 已存桶缺记录", async () => {
    expect(await adminTestStorageBackend({})).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    const missingSecret = await adminTestStorageBackend({ ...input, secret: undefined });
    expect(missingSecret.error?.message).toContain("SECRET_REQUIRED");
    mockConnection.mockResolvedValueOnce(null);
    const missing = await adminTestStorageBackend({ ...input, id: "b1", secret: undefined });
    expect(missing.error?.message).toContain("STORAGE_BACKEND_NOT_FOUND");
  });

  it("已存桶测试成功后记录结果", async () => {
    globalThis.fetch = mock(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    const result = await adminTestStorageBackend({ ...input, id: "b1", secret: undefined });
    expect(result.ok).toBe(true);
    expect(mockRecordTest).toHaveBeenCalledWith("b1", "success", "连接成功");
  });
});

describe("storage callback edge coverage", () => {
  it("记录测试结果失败被吞掉，不影响响应", async () => {
    globalThis.fetch = mock(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    mockRecordTest.mockRejectedValueOnce(new Error("record boom"));
    const result = await adminTestStorageBackend({ ...input, id: "b1", secret: undefined });
    expect(result.ok).toBe(true);
  });

  it("失败清理删除也失败时仍返回原始失败", async () => {
    globalThis.fetch = mock(async () => ({ ok: false, status: 403 })) as unknown as typeof fetch;
    deleteObject.mockRejectedValueOnce(new Error("cleanup boom"));
    const result = await adminTestStorageBackend(input);
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_UNAVAILABLE" } });
  });
});
