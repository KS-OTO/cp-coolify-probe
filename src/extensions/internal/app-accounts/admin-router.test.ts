/**
 * Admin 端 `appAccountsAdminRouter` 单测（A12/A13 读链路）。
 *
 * 覆盖：日期序列化（Date → ISO）、游标非法 → `VALIDATION_ERROR`、
 * 账号缺失 → `NOT_FOUND`、无权限 → `FORBIDDEN`、关联 tab 的载荷映射。
 * SQL 与契约层校验不在本文件断言范围（分别由 `src/data/*.test.ts` 与
 * `src/lib/openapi/*` 覆盖）。
 */
import { call, ORPCError } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockHasPermission = mock(async () => true);

mock.module("@/data/api-keys", () => ({
  authenticateApiKey: async () => null,
}));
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

const mockListAccounts = mock(async () => ({
  items: [],
  total: 0,
  totalCapped: false,
  nextCursor: null,
}));
const mockParseAccountCursor = mock(() => null as null | { value: Date | null; accountId: string });
mock.module("@/data/app-accounts-admin", () => ({
  listAdminAppAccounts: (...args: unknown[]) => mockListAccounts(...(args as [])),
  parseAdminAccountCursor: (...args: unknown[]) => mockParseAccountCursor(...(args as [])),
}));

const mockGetAccount = mock(async () => null);
mock.module("@/data/app-account-detail", () => ({
  getAdminAppAccount: (...args: unknown[]) => mockGetAccount(...(args as [])),
}));

const mockListDevices = mock(async () => ({ items: [], nextCursor: null }));
mock.module("@/data/devices-admin", () => ({
  listAdminAccountDevices: (...args: unknown[]) => mockListDevices(...(args as [])),
  parseAdminDeviceCursor: () => ({ lastSeenAt: null, deviceId: "dev_01" }),
}));

const mockListRuleFiles = mock(async () => ({ items: [], nextCursor: null }));
const mockParseRuleFileCursor = mock(() => null as null | { updatedAt: Date; id: string });
mock.module("@/data/app-account-rule-files", () => ({
  listAdminAccountRuleFiles: (...args: unknown[]) => mockListRuleFiles(...(args as [])),
  parseAdminAccountRuleFileCursor: (...args: unknown[]) => mockParseRuleFileCursor(...(args as [])),
}));

const mockListConsents = mock(async () => []);
const mockActivity = mock(async () => ({ notifications: [], feedback: [] }));
mock.module("@/data/app-account-relations", () => ({
  listAdminAccountConsents: (...args: unknown[]) => mockListConsents(...(args as [])),
  getAdminAccountActivity: (...args: unknown[]) => mockActivity(...(args as [])),
}));

// mock.module 必须先于被测模块装配
const { APP_ACCOUNTS_ADMIN_PERMS, appAccountsAdminRouter } = await import("./admin-router");

/** 构造调用上下文（模板 Context 只用到 env 与 requestId 时取最小集）。 */
function ctx() {
  return { env: {}, requestId: "req-1" } as never;
}

const AT = new Date("2026-11-02T03:04:05.000Z");

beforeEach(() => {
  mockHasPermission.mockClear();
  mockHasPermission.mockImplementation(async () => true);
  mockListAccounts.mockClear();
  mockGetAccount.mockClear();
  mockListDevices.mockClear();
  mockListConsents.mockClear();
  mockActivity.mockClear();
  mockParseAccountCursor.mockClear();
  mockListRuleFiles.mockClear();
  mockParseRuleFileCursor.mockClear();
});

describe("appAccountsAdmin.list", () => {
  it("把 Date 序列化为 ISO 并透传分页信息", async () => {
    mockListAccounts.mockImplementationOnce(async () => ({
      items: [
        {
          accountId: "acc_01",
          displayName: "Alice",
          emailMasked: "a***@example.com",
          locale: "zh-CN",
          timezone: "Asia/Shanghai",
          idpIssuer: "https://casdoor.example.com",
          lastAuthAt: AT,
          createdAt: AT,
          activeDevices: 2,
          totalDevices: 3,
          policyId: "pol_01",
          policyName: "Alice 的防护配置",
          policyStatus: "active",
          grantedConsents: 2,
          revokedConsents: 1,
          unsetConsents: 0,
        },
      ],
      total: 1,
      totalCapped: false,
      nextCursor: "cur_1",
    }));

    const result = await call(appAccountsAdminRouter.list, { limit: 20 }, { context: ctx() });

    expect(result.items[0]?.lastAuthAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.items[0]?.createdAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.nextCursor).toBe("cur_1");
    expect(mockHasPermission).toHaveBeenCalledWith(expect.any(String), APP_ACCOUNTS_ADMIN_PERMS.view);
  });

  it("游标无法解析时抛 VALIDATION_ERROR 且不查库", async () => {
    mockParseAccountCursor.mockReturnValueOnce(null);
    const promise = call(appAccountsAdminRouter.list, { cursor: "broken", limit: 20 }, { context: ctx() });

    await expect(promise).rejects.toBeInstanceOf(ORPCError);
    await expect(promise).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      data: { field: "cursor", reason: "malformed" },
    });
    expect(mockListAccounts).not.toHaveBeenCalled();
  });

  it("无权限时抛 FORBIDDEN 且不查库", async () => {
    mockHasPermission.mockImplementationOnce(async () => false);
    const promise = call(appAccountsAdminRouter.list, { limit: 20 }, { context: ctx() });

    await expect(promise).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockListAccounts).not.toHaveBeenCalled();
  });
});

describe("appAccountsAdmin.get", () => {
  it("账号缺失时抛 NOT_FOUND", async () => {
    mockGetAccount.mockImplementationOnce(async () => null);
    const promise = call(appAccountsAdminRouter.get, { accountId: "acc_missing" }, { context: ctx() });

    await expect(promise).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("返回序列化后的账号、策略集与计数", async () => {
    mockGetAccount.mockImplementationOnce(async () => ({
      account: {
        accountId: "acc_01",
        displayName: "Alice",
        emailMasked: "a***@example.com",
        locale: "zh-CN",
        timezone: "Asia/Shanghai",
        idpIssuer: "https://casdoor.example.com",
        casdoorSubSuffix: "ea2543",
        lastAuthAt: AT,
        createdAt: AT,
        updatedAt: AT,
      },
      devices: { active: 2, total: 3 },
      policy: {
        policyId: "pol_01",
        name: "Alice 的防护配置",
        status: "active",
        policyRevision: 7,
        entriesRevision: 5,
        networkPolicyRevision: 2,
        mergeSpecVersion: "1",
        updatedAt: AT,
      },
      consent: { granted: 2, revoked: 1 },
      counts: { notificationUnread: 2, feedbackOpen: 2, diagnostics: 1 },
      legacyUserId: null,
    }));

    const result = await call(appAccountsAdminRouter.get, { accountId: "acc_01" }, { context: ctx() });

    expect(result.account.updatedAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.policy?.updatedAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.policy?.mergeSpecVersion).toBe("1");
    expect(result.counts.diagnostics).toBe(1);
  });
});

describe("appAccountsAdmin.listDevices / listConsents / recentActivity", () => {
  it("设备行日期转 ISO", async () => {
    mockListDevices.mockImplementationOnce(async () => ({
      items: [
        {
          deviceId: "dev_01",
          name: "MacBook",
          platform: "macos",
          appVersion: "2.0.0",
          role: "master",
          status: "active",
          lastHeartbeatAt: AT,
          lastSeenAt: AT,
          joinedVia: "claim",
          joinedAt: AT,
          endedAt: null,
          slotHeld: true,
        },
      ],
      nextCursor: null,
    }));

    const result = await call(
      appAccountsAdminRouter.listDevices,
      { accountId: "acc_01", limit: 20 },
      { context: ctx() },
    );

    expect(result.items[0]?.joinedAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.items[0]?.endedAt).toBeNull();
  });

  it("同意行日期转 ISO", async () => {
    mockListConsents.mockImplementationOnce(async () => [
      {
        deviceId: "dev_01",
        deviceName: "MacBook",
        state: "granted",
        consentEpoch: 2,
        consentVersion: "1",
        policyVersion: "2026-10",
        consentedAt: AT,
        revokedAt: null,
        updatedAt: AT,
      },
    ]);

    const result = await call(appAccountsAdminRouter.listConsents, { accountId: "acc_01" }, { context: ctx() });

    expect(result.items[0]?.consentedAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.items[0]?.state).toBe("granted");
  });

  it("最近活动两侧日期转 ISO", async () => {
    mockActivity.mockImplementationOnce(async () => ({
      notifications: [
        {
          notificationId: "ntf_01",
          kind: "protection",
          titleKey: "app.notification.protection",
          severity: "info",
          read: false,
          createdAt: AT,
        },
      ],
      feedback: [{ feedbackId: "fb_01", category: "bug", status: "received", createdAt: AT }],
    }));

    const result = await call(appAccountsAdminRouter.recentActivity, { accountId: "acc_01" }, { context: ctx() });

    expect(result.notifications[0]?.createdAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.feedback[0]?.createdAt).toBe("2026-11-02T03:04:05.000Z");
  });
});

describe("appAccountsAdmin.listLegacyRuleFiles", () => {
  it("文件行日期转 ISO 并透传分页", async () => {
    mockListRuleFiles.mockImplementationOnce(async () => ({
      items: [
        {
          id: "rf_01",
          name: "rules.jsonl",
          sizeBytes: 2048,
          lineCount: 120,
          version: 3,
          lastDeviceId: null,
          createdAt: AT,
          updatedAt: AT,
        },
      ],
      nextCursor: "cur_files",
    }));

    const result = await call(
      appAccountsAdminRouter.listLegacyRuleFiles,
      { accountId: "acc_01", limit: 20 },
      { context: ctx() },
    );

    expect(result.items[0]?.createdAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.items[0]?.updatedAt).toBe("2026-11-02T03:04:05.000Z");
    expect(result.nextCursor).toBe("cur_files");
    expect(mockHasPermission).toHaveBeenCalledWith(expect.any(String), APP_ACCOUNTS_ADMIN_PERMS.view);
    expect(mockListRuleFiles).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "acc_01", limit: 20, cursor: undefined }),
    );
  });

  it("非法游标抛 VALIDATION_ERROR 且不查库", async () => {
    mockParseRuleFileCursor.mockReturnValueOnce(null);
    const promise = call(
      appAccountsAdminRouter.listLegacyRuleFiles,
      { accountId: "acc_01", limit: 20, cursor: "broken" },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      data: { field: "cursor", reason: "malformed" },
    });
    expect(mockListRuleFiles).not.toHaveBeenCalled();
  });

  it("账号不存在时抛 NOT_FOUND", async () => {
    mockListRuleFiles.mockImplementationOnce(async () => null);
    const promise = call(
      appAccountsAdminRouter.listLegacyRuleFiles,
      { accountId: "acc_missing", limit: 20 },
      { context: ctx() },
    );

    await expect(promise).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("合法游标解析后透传给数据层", async () => {
    const parsed = { updatedAt: AT, id: "rf_00" };
    mockParseRuleFileCursor.mockReturnValueOnce(parsed);
    await call(
      appAccountsAdminRouter.listLegacyRuleFiles,
      { accountId: "acc_01", limit: 20, cursor: "good" },
      { context: ctx() },
    );

    expect(mockListRuleFiles).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc_01", cursor: parsed }));
  });
});
