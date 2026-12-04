/**
 * Organization API Procedure 测试：租户资料/成员读取与 404 映射。
 *
 * 中间件以 passthrough 替换，直接验证 handler 对 orgId 与 DAL 的使用。
 */
import { describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["organization"].join("");

mock.module("server-only", () => ({}));

const mockGetOrganizationById = mock(async () => ({
  id: "org-1",
  name: "Org",
  slug: "org",
  memberCount: 2,
}));
const mockListOrganizationMembers = mock(async () => [
  { memberId: "m-1", id: "u-1", name: "Alice", email: null, role: "owner" },
]);
mock.module("@/data/organizations", () => ({
  getOrganizationById: mockGetOrganizationById,
}));
mock.module("@/data/organizations-members", () => ({
  listOrganizationMembers: mockListOrganizationMembers,
}));

const { os } = await import("@orpc/server");
type TestContext = {
  headers: Headers;
  user: null;
  authType: "api-key";
  requestId: string;
  ip: string;
  apiKeyConfigId: string;
  apiKeyOrganizationId: string;
  keyPermissions: Record<string, string[]>;
};
const base = os.$context<TestContext>();
const passthrough = base.middleware(({ next }) => next());
mock.module("@/server/middlewares", () => ({
  authMiddleware: passthrough,
  requireOrganizationKey: passthrough,
}));

const { call } = await import("@orpc/server");
const { organizationApi } = await import("./organization-api");

const context: TestContext = {
  headers: new Headers(),
  user: null,
  authType: "api-key",
  requestId: "req-1",
  ip: "127.0.0.1",
  apiKeyConfigId: TEST_FIXTURE_1,
  apiKeyOrganizationId: "org-1",
  keyPermissions: { organization: ["read"] },
};

describe("organizationApi procedures", () => {
  it("profile：按 API Key 组织读取资料", async () => {
    const result = await call(organizationApi.profile, {}, { context });
    expect(result).toEqual({ id: "org-1", name: "Org", slug: "org", memberCount: 2 });
    expect(mockGetOrganizationById).toHaveBeenCalledWith("org-1");
  });

  it("profile：组织不存在 → NOT_FOUND", async () => {
    mockGetOrganizationById.mockResolvedValueOnce(null);
    await expect(call(organizationApi.profile, {}, { context })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("members：组织成员 DTO 映射（id → userId）", async () => {
    const result = await call(organizationApi.members, {}, { context });
    expect(result).toEqual({
      items: [{ memberId: "m-1", userId: "u-1", name: "Alice", email: null, role: "owner" }],
    });
  });
});
