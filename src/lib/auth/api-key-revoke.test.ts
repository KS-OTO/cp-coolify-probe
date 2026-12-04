/**
 * api-key 级联吊销出口测试（A-48：用户 / 组织 / 成员移出）。
 *
 * 通过 mock.module 隔离官方端点与 DAL，仅断言调用范围与计数聚合。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockUpdateApiKey = mock(async (): Promise<unknown> => ({ id: "k1" }));
mock.module("@/lib/auth", () => ({ auth: { api: { updateApiKey: mockUpdateApiKey } } }));

const mockListEnabledIds = mock(async (): Promise<string[]> => []);
const mockDisablePluginApiKeys = mock(async (): Promise<number> => 0);
const mockRevokeLegacyByUser = mock(async (): Promise<number> => 0);
mock.module("@/data/api-keys", () => ({
  disablePluginApiKeys: mockDisablePluginApiKeys,
  listEnabledPluginApiKeyIds: mockListEnabledIds,
  revokeApiKeysByUser: mockRevokeLegacyByUser,
}));

import { revokeApiKeysForMemberRemoval, revokeApiKeysForOrganization, revokeApiKeysForUser } from "./api-key-revoke";

beforeEach(() => {
  mockUpdateApiKey.mockReset();
  mockUpdateApiKey.mockResolvedValue({ id: "k1" });
  mockListEnabledIds.mockReset();
  mockListEnabledIds.mockResolvedValue([]);
  mockDisablePluginApiKeys.mockReset();
  mockDisablePluginApiKeys.mockResolvedValue(0);
  mockRevokeLegacyByUser.mockReset();
  mockRevokeLegacyByUser.mockResolvedValue(0);
});

describe("revokeApiKeysForUser", () => {
  it("逐行走官方端点 + 组织 Key/legacy 批量失效，返回合计", async () => {
    mockListEnabledIds.mockResolvedValue(["k1", "k2"]);
    mockDisablePluginApiKeys.mockResolvedValue(1);
    mockRevokeLegacyByUser.mockResolvedValue(2);

    await expect(revokeApiKeysForUser("user-1")).resolves.toBe(5);
    expect(mockListEnabledIds).toHaveBeenCalledWith("user-1", "default");
    expect(mockUpdateApiKey).toHaveBeenNthCalledWith(1, {
      body: { keyId: "k1", userId: "user-1", enabled: false },
    });
    expect(mockUpdateApiKey).toHaveBeenNthCalledWith(2, {
      body: { keyId: "k2", userId: "user-1", enabled: false },
    });
    expect(mockDisablePluginApiKeys).toHaveBeenCalledWith({
      configId: "organization",
      createdBy: "user-1",
    });
    expect(mockRevokeLegacyByUser).toHaveBeenCalledWith("user-1");
  });

  it("官方端点单行失败不中断级联（其余仍计数）", async () => {
    mockListEnabledIds.mockResolvedValue(["k1", "k2"]);
    mockUpdateApiKey.mockRejectedValueOnce(new Error("owner disabled"));

    await expect(revokeApiKeysForUser("user-1")).resolves.toBe(1);
    expect(mockUpdateApiKey).toHaveBeenCalledTimes(2);
  });

  it("官方端点不可用 → 跳过逐行吊销，仍执行批量失效", async () => {
    mock.module("@/lib/auth", () => ({ auth: { api: {} } }));
    mockListEnabledIds.mockResolvedValue(["k1"]);
    mockDisablePluginApiKeys.mockResolvedValue(1);

    await expect(revokeApiKeysForUser("user-1")).resolves.toBe(1);
    expect(mockUpdateApiKey).not.toHaveBeenCalled();
    mock.module("@/lib/auth", () => ({ auth: { api: { updateApiKey: mockUpdateApiKey } } }));
  });
});

describe("组织维度级联", () => {
  it("组织删除 → 该组织全部组织 Key 失效", async () => {
    mockDisablePluginApiKeys.mockResolvedValue(3);
    await expect(revokeApiKeysForOrganization("org-9")).resolves.toBe(3);
    expect(mockDisablePluginApiKeys).toHaveBeenCalledWith({
      configId: "organization",
      referenceId: "org-9",
    });
  });

  it("成员移出 → 仅该成员签发的组织 Key 失效", async () => {
    mockDisablePluginApiKeys.mockResolvedValue(2);
    await expect(revokeApiKeysForMemberRemoval("org-9", "user-1")).resolves.toBe(2);
    expect(mockDisablePluginApiKeys).toHaveBeenCalledWith({
      configId: "organization",
      referenceId: "org-9",
      createdBy: "user-1",
    });
  });
});
