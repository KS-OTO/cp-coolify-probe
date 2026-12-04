import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockGuard = mock(async () => ({ ok: true, session: { user: { id: "admin-1" } } }));
mock.module("@/lib/auth/admin-action-guard", () => ({ requireSensitiveAdmin: mockGuard }));
const mockList = mock(async () => [] as Array<{ id: string; enabled: boolean; publicBaseUrl: string | null }>);
mock.module("@/data/storage-backends", () => ({ listStorageBackends: mockList }));
const mockSetOne = mock(async () => undefined);
const mockSetMany = mock(async () => undefined);
mock.module("@/data/storage-routing", () => ({
  setStorageScopeRoute: mockSetOne,
  setStorageScopeRoutes: mockSetMany,
}));
mock.module("./storage-settings-support", () => ({
  auditStorage: mock(async () => undefined),
  toStorageFailure: () => ({ ok: false, error: { code: "INTERNAL_ERROR" } }),
  validateRouteTargets: () => null,
}));

const { adminSetStorageRoute, adminSetStorageRoutes } = await import("./storage-routing-actions");

beforeEach(() => {
  mockSetOne.mockClear();
  mockSetMany.mockClear();
});

describe("storage routing actions", () => {
  it("非法入参直接拒绝", async () => {
    expect(await adminSetStorageRoute({})).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(await adminSetStorageRoutes([])).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("单条/批量路由写入走 DAL", async () => {
    await expect(adminSetStorageRoute({ scope: "avatar", backendId: null })).resolves.toMatchObject({
      ok: true,
    });
    await expect(
      adminSetStorageRoutes([
        { scope: "avatar", backendId: null },
        { scope: "document", backendId: null },
      ]),
    ).resolves.toMatchObject({ ok: true });
    expect(mockSetOne).toHaveBeenCalledWith("avatar", null);
    expect(mockSetMany).toHaveBeenCalledTimes(1);
  });
});
