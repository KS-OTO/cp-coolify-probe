/**
 * Admin 端 `devicesAdminRouter` 单测（A13 设备处置写链路）。
 *
 * 覆盖：归属校验、主设备拒绝、确认名不匹配、成功写入 + 审计、设备缺失。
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

const mockReadDevice = mock(async () => ({
  deviceId: "dev_01",
  accountId: "acc_01",
  name: "Windows 工作站",
  platform: "windows",
  role: "member",
  status: "active",
  publicKeySpki: "spki",
  createdAt: new Date("2026-10-01T00:00:00.000Z"),
}));
mock.module("@/data/devices", () => ({
  readDevice: (...args: unknown[]) => mockReadDevice(...(args as [])),
}));

const mockUnbind = mock(async () => ({ unbound: true }));
const mockForceLogout = mock(async () => ({ revokedSessions: 3 }));
mock.module("@/data/devices-admin", () => ({
  unbindAdminDevice: (...args: unknown[]) => mockUnbind(...(args as [])),
  forceLogoutAdminDevice: (...args: unknown[]) => mockForceLogout(...(args as [])),
}));

const mockAudit = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: (...args: unknown[]) => mockAudit(...(args as [])),
}));

const { DEVICES_ADMIN_PERMS, devicesAdminRouter } = await import("./admin-router");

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
  mockUnbind.mockClear();
  mockForceLogout.mockClear();
  mockAudit.mockClear();
});

describe("devicesAdmin.unbind", () => {
  it("member 设备 + 名称匹配 → 解绑并写审计", async () => {
    const result = await call(
      devicesAdminRouter.unbind,
      { accountId: "acc_01", deviceId: "dev_01", confirmName: "Windows 工作站", reason: "用户换机" },
      { context: ctx() },
    );

    expect(result).toEqual({ deviceId: "dev_01", unbound: true });
    expect(mockHasPermission).toHaveBeenCalledWith("admin", DEVICES_ADMIN_PERMS.manage);
    expect(mockAudit).toHaveBeenCalledTimes(1);
    expect(mockAudit.mock.calls[0]?.[0]).toMatchObject({
      action: "device.unbind",
      targetId: "dev_01",
      actorRole: "admin",
      metadata: { accountId: "acc_01", unbound: true, reason: "用户换机" },
    });
  });

  it("确认名不匹配 → VALIDATION_ERROR 且不写入", async () => {
    const promise = call(
      devicesAdminRouter.unbind,
      { accountId: "acc_01", deviceId: "dev_01", confirmName: "别的设备" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      data: { field: "confirmName", reason: "mismatch" },
    });
    expect(mockUnbind).not.toHaveBeenCalled();
  });

  it("主设备 → VALIDATION_ERROR 且不写入", async () => {
    mockReadDevice.mockImplementationOnce(async () => ({
      deviceId: "dev_01",
      accountId: "acc_01",
      name: "MacBook",
      platform: "macos",
      role: "master",
      status: "active",
      publicKeySpki: "spki",
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
    }));

    const promise = call(
      devicesAdminRouter.unbind,
      { accountId: "acc_01", deviceId: "dev_01", confirmName: "MacBook" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ data: { field: "deviceId", reason: "master_device" } });
    expect(mockUnbind).not.toHaveBeenCalled();
    expect(mockAudit).toHaveBeenCalledTimes(1);
    expect(mockAudit.mock.calls[0]?.[0]).toMatchObject({
      status: "error",
      metadata: { outcome: "denied", reason: "master_device" },
    });
  });

  it("设备属于其他账号 → VALIDATION_ERROR not_owned", async () => {
    const promise = call(
      devicesAdminRouter.unbind,
      { accountId: "acc_02", deviceId: "dev_01", confirmName: "Windows 工作站" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ data: { field: "deviceId", reason: "not_owned" } });
    expect(mockUnbind).not.toHaveBeenCalled();
  });

  it("设备不存在 → NOT_FOUND", async () => {
    mockReadDevice.mockImplementationOnce(async () => null);
    const promise = call(
      devicesAdminRouter.unbind,
      { accountId: "acc_01", deviceId: "dev_missing", confirmName: "x" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("未释放任何归属 → CONFLICT 并写拒绝审计", async () => {
    mockUnbind.mockImplementationOnce(async () => ({ unbound: false }));

    const promise = call(
      devicesAdminRouter.unbind,
      { accountId: "acc_01", deviceId: "dev_01", confirmName: "Windows 工作站" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({
      code: "CONFLICT",
      data: { field: "deviceId", reason: "no_active_link" },
    });
    expect(mockAudit).toHaveBeenCalledTimes(1);
    expect(mockAudit.mock.calls[0]?.[0]).toMatchObject({
      action: "device.unbind",
      status: "error",
      metadata: { accountId: "acc_01", outcome: "denied", reason: "no_active_link" },
    });
  });
});

describe("devicesAdmin.forceLogout", () => {
  it("成功后返回吊销会话数并写审计", async () => {
    const result = await call(
      devicesAdminRouter.forceLogout,
      { accountId: "acc_01", deviceId: "dev_01" },
      { context: ctx() },
    );

    expect(result).toEqual({ deviceId: "dev_01", revokedSessions: 3 });
    expect(mockAudit.mock.calls[0]?.[0]).toMatchObject({
      action: "device.force-logout",
      metadata: { accountId: "acc_01", revokedSessions: 3, reason: null },
    });
  });
});
