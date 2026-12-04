/**
 * API Key 插件端点缺失时的 fail-closed 语义（独立文件：模块 mock 首次加载即缺失）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("@better-auth/api-key", () => ({
  apiKey: () => ({ id: "api-key" }),
}));
mock.module("@/lib/auth", () => ({ auth: { api: {} } }));
mock.module("@/data/profile", () => ({
  getProfile: mock(async () => ({ id: "user-1", role: "user", banned: false })),
}));
const authenticateApiKey = mock(async () => ({
  id: "legacy-1",
  userId: "user-1",
  prefix: "otb_live_abcd",
}));
const disablePluginApiKeys = mock(async () => 0);
const listEnabledPluginApiKeyIds = mock(async () => ["k1"]);
const revokeApiKeysByUser = mock(async () => 1);
mock.module("@/data/api-keys", () => ({
  authenticateApiKey,
  disablePluginApiKeys,
  listEnabledPluginApiKeyIds,
  readApiKeyCreatedBy: () => null,
  resolveCreatorPermissionPoints: async () => [],
  resolveOrganizationApiKeyActor: async () => ({ status: "member-required" }),
  revokeApiKeysByUser,
}));

const { revokeApiKeysForUser, verifyApiKeyForRequest } = await import("./api-key-server-plugin");

beforeEach(() => {
  authenticateApiKey.mockClear();
});

describe("API Key 插件端点缺失（fail-closed）", () => {
  it("verify 端点缺失 → 拒绝且不回退 legacy", async () => {
    const result = await verifyApiKeyForRequest("cp_live_missingendpoint");
    expect(result).toMatchObject({ ok: false, status: 401, code: "KEY_NOT_FOUND" });
    expect(authenticateApiKey).not.toHaveBeenCalled();
  });

  it("官方吊销端点缺失 → 仅 legacy 行计数（不因端点缺失中断）", async () => {
    await expect(revokeApiKeysForUser("user-1")).resolves.toBe(1);
  });
});
