/**
 * Admin 端 `policiesAdminRouter` 单测（A14 读链路 + 停用写链路）。
 *
 * 覆盖：详情映射、条目游标非法、网络策略空值、回执日期序列化、
 * 停用的名称校验 / 已归档冲突 / 成功审计。
 */
import { call } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockHasPermission = mock(async () => true);

mock.module("@/data/api-keys", () => ({ authenticateApiKey: async () => null }));
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: (...args: unknown[]) => mockHasPermission(...(args as [string, string])),
  hasPermissionSync: () => true,
}));
mock.module("@/lib/auth/session-user", () => ({
  getUserRole: () => "admin",
  isAdminUser: () => true,
  getUserBanned: () => false,
}));
mock.module("@/data/profile", () => ({
  getProfile: async () => ({ id: "admin-1", banned: false, role: "admin" }),
}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({
        response: {
          user: { id: "admin-1", email: "admin@x.c", name: "Admin", role: "admin" },
          session: { id: "s1", expiresAt: new Date(Date.now() + 86_400_000) },
        },
      }),
    },
  },
}));

const AT = new Date("2026-11-02T03:04:05.000Z");

const detail = () => ({
  policyId: "pol_01",
  accountId: "acc_01",
  accountDisplayName: "Alice",
  accountEmailMasked: "a***@example.com",
  name: "Alice 的防护配置",
  status: "active",
  policyRevision: 7,
  entriesRevision: 5,
  networkPolicyRevision: 2,
  mergeSpecVersion: "1",
  createdAt: AT,
  updatedAt: AT,
  activeEntryCount: 4,
  deletedEntryCount: 2,
  blacklistCount: 3,
  whitelistCount: 1,
  sourceEntryCount: 2,
  devices: [{ deviceId: "dev_01", name: "MacBook", role: "master", status: "active", lastSeenAt: AT }],
  deviceCount: 2,
});

const mockGetPolicy = mock(async () => detail());
const mockListEntries = mock(async () => ({ items: [], nextCursor: null }));
const mockGetNetwork = mock(async () => null);
const mockListReceipts = mock(async () => []);
const mockDeactivate = mock(async () => ({ archived: true }));
mock.module("@/data/policies-admin", () => ({
  getAdminPolicy: (...args: unknown[]) => mockGetPolicy(...(args as [])),
  listAdminPolicyEntries: (...args: unknown[]) => mockListEntries(...(args as [])),
  getAdminNetworkPolicy: (...args: unknown[]) => mockGetNetwork(...(args as [])),
  listAdminPolicyReceipts: (...args: unknown[]) => mockListReceipts(...(args as [])),
  deactivateAdminPolicy: (...args: unknown[]) => mockDeactivate(...(args as [])),
  parseAdminEntryCursor: () => null,
}));

const mockAudit = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: (...args: unknown[]) => mockAudit(...(args as [])),
}));

const { POLICIES_ADMIN_PERMS, policiesAdminRouter } = await import("./admin-router");

function ctx() {
  return {
    env: {},
    requestId: "req-1",
    ip: "127.0.0.1",
    user: { id: "admin-1", name: "Admin", email: "admin@x.c", role: "admin" },
  } as never;
}

beforeEach(() => {
  mockHasPermission.mockClear();
  mockHasPermission.mockImplementation(async () => true);
  mockGetPolicy.mockClear();
  mockGetPolicy.mockImplementation(async () => detail());
  mockListEntries.mockClear();
  mockGetNetwork.mockClear();
  mockListReceipts.mockClear();
  mockDeactivate.mockClear();
  mockDeactivate.mockImplementation(async () => ({ archived: true }));
  mockAudit.mockClear();
});

describe("policiesAdmin.get", () => {
  it("映射计数与设备摘要，日期转 ISO", async () => {
    const result = await call(policiesAdminRouter.get, { policyId: "pol_01" }, { context: ctx() });

    expect(mockHasPermission).toHaveBeenCalledWith("admin", POLICIES_ADMIN_PERMS.view);
    expect(result.kindCounts).toEqual({
      activeEntries: 4,
      deletedEntries: 2,
      blacklist: 3,
      whitelist: 1,
      fromSource: 2,
    });
    expect(result.devices.samples[0]?.lastSeenAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.updatedAt).toBe("2026-11-02T03:04:05.000Z");
  });

  it("策略集不存在 → NOT_FOUND", async () => {
    mockGetPolicy.mockImplementationOnce(async () => null);
    const promise = call(policiesAdminRouter.get, { policyId: "pol_missing" }, { context: ctx() });

    await expect(promise).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("policiesAdmin.listEntries", () => {
  it("游标非法 → VALIDATION_ERROR 且不查库", async () => {
    const promise = call(
      policiesAdminRouter.listEntries,
      { policyId: "pol_01", cursor: "broken", includeDeleted: false, limit: 20 },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ data: { field: "cursor", reason: "malformed" } });
    expect(mockListEntries).not.toHaveBeenCalled();
  });

  it("无游标时正常查询并序列化日期", async () => {
    mockListEntries.mockImplementationOnce(async () => ({
      items: [
        {
          entryId: "ent_01",
          kind: "blacklist",
          entryType: "domain",
          pattern: "ads.example.com",
          rawPattern: "ADS.example.com",
          origin: "user",
          sourceId: null,
          note: null,
          category: null,
          enabled: true,
          deletedAt: null,
          updatedAt: AT,
        },
      ],
      nextCursor: null,
    }));

    const result = await call(
      policiesAdminRouter.listEntries,
      { policyId: "pol_01", includeDeleted: false, limit: 20 },
      { context: ctx() },
    );

    expect(result.items[0]?.updatedAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.items[0]?.deletedAt).toBeNull();
  });

  it("筛选入参透传给 DAL（q 原样下传，通配符转义由数据层负责）", async () => {
    await call(
      policiesAdminRouter.listEntries,
      {
        policyId: "pol_01",
        q: "100%_ads",
        entryType: "regex",
        origin: "source",
        enabled: false,
        includeDeleted: false,
        limit: 20,
      },
      { context: ctx() },
    );

    expect(mockListEntries).toHaveBeenCalledWith(
      expect.objectContaining({
        policyId: "pol_01",
        q: "100%_ads",
        entryType: "regex",
        origin: "source",
        enabled: false,
        cursor: undefined,
      }),
    );
  });
});

describe("policiesAdmin.getNetwork / listReceipts", () => {
  it("无网络策略记录返回 null", async () => {
    await expect(call(policiesAdminRouter.getNetwork, { policyId: "pol_01" }, { context: ctx() })).resolves.toEqual({
      networkPolicy: null,
    });
  });

  it("回执日期转 ISO", async () => {
    mockListReceipts.mockImplementationOnce(async () => [
      {
        deviceId: "dev_01",
        deviceName: "MacBook",
        deviceStatus: "active",
        revision: 7,
        result: "applied",
        errorCode: null,
        appliedAt: AT,
        durationMs: 120,
        conflictCount: 0,
      },
    ]);

    const result = await call(policiesAdminRouter.listReceipts, { policyId: "pol_01", limit: 10 }, { context: ctx() });

    expect(result.items[0]?.appliedAt).toBe("2026-11-02T03:04:05.000Z");
  });
});

describe("policiesAdmin.deactivate", () => {
  it("名称不匹配 → VALIDATION_ERROR 且不写入", async () => {
    const promise = call(
      policiesAdminRouter.deactivate,
      { policyId: "pol_01", confirmName: "错的名称" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      data: { field: "confirmName", reason: "mismatch" },
    });
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it("已归档 → CONFLICT 且不写入", async () => {
    mockGetPolicy.mockImplementationOnce(async () => ({ ...detail(), status: "archived" }));
    const promise = call(
      policiesAdminRouter.deactivate,
      { policyId: "pol_01", confirmName: "Alice 的防护配置" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it("成功归档并写审计", async () => {
    const result = await call(
      policiesAdminRouter.deactivate,
      { policyId: "pol_01", confirmName: "Alice 的防护配置", reason: "用户注销" },
      { context: ctx() },
    );

    expect(result.status).toBe("archived");
    expect(mockHasPermission).toHaveBeenCalledWith("admin", POLICIES_ADMIN_PERMS.manage);
    expect(mockAudit.mock.calls[0]?.[0]).toMatchObject({
      action: "policy.deactivate",
      targetId: "pol_01",
      actorRole: "admin",
      metadata: { accountId: "acc_01", reason: "用户注销" },
    });
  });

  it("并发下归档失败（影响 0 行）→ CONFLICT", async () => {
    mockDeactivate.mockImplementationOnce(async () => ({ archived: false }));
    const promise = call(
      policiesAdminRouter.deactivate,
      { policyId: "pol_01", confirmName: "Alice 的防护配置" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
