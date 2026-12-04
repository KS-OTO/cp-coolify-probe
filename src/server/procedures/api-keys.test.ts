/**
 * API Keys oRPC Procedure 测试（契约 §7.2.6）
 *
 * - 认证：未登录 → 401
 * - revoke 双路径：无 api-keys.revoke 权限仅本人可吊销（他人 → 404 模糊）；
 *   admin（有权限）可吊销任意 Key；已吊销/不存在 → 404
 * - adminList：要求 api-keys.view；合并历史 api_keys 与插件 apikey（default 配置），
 *   按创建时间倒序、截断 100 条，DTO 含 userId 不含 keyHash/明文
 * - create：明文仅返回一次
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── db mock（adminList 直接查 legacy api_keys + 插件 apikey 两表）───

const selectMock = mock();
mock.module("@/db", () => ({ db: { select: selectMock } }));

/**
 * 构造一条 adminList 使用的 select 链：
 * - legacy：select().from(apiKeys).orderBy().limit()
 * - plugin：select().from(apikey).where().orderBy().limit()
 *
 * @returns 各链节点的 mock 集合（limit 终端默认返回空数组）
 */
function makeKeySelectChain() {
  const limit = mock(async (): Promise<unknown[]> => []);
  const orderBy = mock(() => ({ limit }));
  const where = mock(() => ({ orderBy }));
  const from = mock(() => ({ where, orderBy }));
  return { from, where, orderBy, limit };
}

// ─── 依赖 mock ──────────────────────────────────────

const mockGetSession = mock(async () => ({ user: null }));
// W7：authenticateSession 以 returnHeaders:true 调用 getSession——适配层保持
// mockGetSession 的 payload 直返测试契约
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};

mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockWrappedGetSession } },
}));

const mockGetProfile = mock(async () => null);
const mockForceLogoutUser = mock(async () => 0);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
  forceLogoutUser: mockForceLogoutUser,
  listUserSessionsForAdmin: mock(async () => []),
}));

const mockListApiKeysByUser = mock(async () => []);
const mockListPluginApiKeysByUser = mock(async () => []);
const mockListOrganizationApiKeysByCreator = mock(async () => []);
const mockPageApiKeysForAdmin = mock(async () => ({ items: [], total: 0, capped: false }));
const mockCreateApiKey = mock(async () => null);
const mockRevokeApiKey = mock(async () => false);
const mockGetApiKeyById = mock(async () => null);
const mockAuthenticateApiKey = mock(async () => null);
const mockDeleteRevokedApiKey = mock(async () => false);
mock.module("@/data/api-keys", () => ({
  listApiKeysByUser: mockListApiKeysByUser,
  listPluginApiKeysByUser: mockListPluginApiKeysByUser,
  listOrganizationApiKeysByCreator: mockListOrganizationApiKeysByCreator,
  pageApiKeysForAdmin: mockPageApiKeysForAdmin,
  createApiKey: mockCreateApiKey,
  revokeApiKey: mockRevokeApiKey,
  getApiKeyById: mockGetApiKeyById,
  authenticateApiKey: mockAuthenticateApiKey,
  deleteRevokedApiKey: mockDeleteRevokedApiKey,
}));

const mockInsertOperationLog = mock(async () => {});
const mockRecordAuditEvent = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
  recordAuditEvent: mockRecordAuditEvent,
}));

// api-keys.revoke / api-keys.view 均为 Admin 专属（S1 收紧）；
// 为独立于真实权限表覆盖「无权限 → 归属校验分支 / 403」与「有权限 → 全局操作」两条路径，
// 此处 mock hasPermission 精确控制。
const mockHasPermission = mock(async () => false);
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: mock(() => false),
  ADMIN_ONLY_PERMISSIONS: {},
  USER_GRANTABLE_PERMISSIONS: [],
}));

// 被测模块动态导入保证 mock.module 先生效（测试专用例外）
const { call } = await import("@orpc/server");
const { apiKeys } = await import("./api-keys");

// A-15：Key 作用域守卫直测（harness 的中间件会重建 context，无法注入 keyPermissions）
const { assertKeyScope } = await import("./api-keys");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

const sampleKey = {
  id: "k1",
  name: "生产环境",
  prefix: "otb_live_ab12",
  status: "active" as const,
  createdVia: "manual" as const,
  lastUsedAt: null,
  expiresAt: null,
  createdAt: new Date(isoDate),
  revokedAt: null,
};

function sessionUser(role: string) {
  return { id: "u1", email: "alice@example.com", name: "Alice", role };
}

function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? { id: "u1", email: "alice@example.com", name: "Alice", role } : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

async function callProc(proc: unknown, input: unknown, role: string | null) {
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["api-keys", "list"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockListApiKeysByUser.mockReset();
  mockListPluginApiKeysByUser.mockReset();
  mockListOrganizationApiKeysByCreator.mockReset();
  mockPageApiKeysForAdmin.mockReset();
  mockCreateApiKey.mockReset();
  mockRevokeApiKey.mockReset();
  mockGetApiKeyById.mockReset();
  mockAuthenticateApiKey.mockReset();
  mockDeleteRevokedApiKey.mockReset();
  mockHasPermission.mockReset();
  mockInsertOperationLog.mockReset();
  mockRecordAuditEvent.mockReset();
  selectMock.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListApiKeysByUser.mockResolvedValue([]);
  mockListPluginApiKeysByUser.mockResolvedValue([]);
  mockListOrganizationApiKeysByCreator.mockResolvedValue([]);
  mockPageApiKeysForAdmin.mockResolvedValue({ items: [], total: 0, capped: false });
  mockCreateApiKey.mockResolvedValue(null);
  mockRevokeApiKey.mockResolvedValue(false);
  mockGetApiKeyById.mockResolvedValue(null);
  mockAuthenticateApiKey.mockResolvedValue(null);
  mockHasPermission.mockResolvedValue(false);
  // 默认 select 链（终端返回空数组）；adminList 用例通过 queueKeySelect 排队
  selectMock.mockImplementation(() => makeKeySelectChain());
});

describe("apiKeys.list", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(apiKeys.list, {}, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("登录后返回本人 Key 列表（DTO 序列化日期，缺省 createdAt desc）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockListApiKeysByUser.mockResolvedValue([sampleKey]);

    const out = await callProc(apiKeys.list, {}, "user");
    const sort = { field: "createdAt", direction: "desc" };
    expect(mockListApiKeysByUser).toHaveBeenCalledWith("u1", sort);
    expect(mockListPluginApiKeysByUser).toHaveBeenCalledWith("u1", undefined, sort);
    expect(mockListOrganizationApiKeysByCreator).toHaveBeenCalledWith("u1", undefined, sort);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: "k1",
      createdAt: isoDate,
      status: "active",
    });
  });

  it("排序入参透传 DAL，并对插件/组织/legacy 合并结果按 name asc 重排", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockListPluginApiKeysByUser.mockResolvedValue([
      { ...sampleKey, id: "p-z", name: "zeta", createdAt: new Date("2026-02-01") },
    ]);
    mockListOrganizationApiKeysByCreator.mockResolvedValue([
      { ...sampleKey, id: "p-a", name: "alpha", createdAt: new Date("2026-03-01") },
    ]);
    mockListApiKeysByUser.mockResolvedValue([
      { ...sampleKey, id: "legacy-m", name: "mike", createdAt: new Date("2026-01-01") },
    ]);

    const out = await callProc(apiKeys.list, { sortBy: "name", sortDirection: "asc" }, "user");
    const sort = { field: "name", direction: "asc" };
    expect(mockListApiKeysByUser).toHaveBeenCalledWith("u1", sort);
    expect(mockListPluginApiKeysByUser).toHaveBeenCalledWith("u1", undefined, sort);
    expect(mockListOrganizationApiKeysByCreator).toHaveBeenCalledWith("u1", undefined, sort);
    expect(out.map((key) => key.id)).toEqual(["p-a", "legacy-m", "p-z"]);
  });

  it("非法排序字段 → BAD_REQUEST（契约白名单拒绝）", async () => {
    await expect(callProc(apiKeys.list, { sortBy: "keyHash" }, "user")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("apiKeys.create", () => {
  it("登录后创建并返回明文一次", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockCreateApiKey.mockResolvedValue({
      key: sampleKey,
      plaintext: "otb_live_secret123",
    });

    const out = await callProc(apiKeys.create, { name: "测试" }, "user");
    const arg = mockCreateApiKey.mock.calls[0]?.[0] as {
      userId: string;
      name: string;
      expiresAt: Date | null | undefined;
      configId?: string;
      organizationId?: string;
    };
    expect(arg).toMatchObject({ userId: "u1", name: "测试" });
    // 不传 expiresAt → undefined（交由插件 defaultExpiresIn=90 天）
    expect(arg.expiresAt).toBeUndefined();
    expect(arg.configId).toBeUndefined();
    expect(out.plaintext).toBe("otb_live_secret123");
    expect(out.key).toMatchObject({ id: "k1" });
  });

  it("组织 Key 已冻结：configId 或 organizationId 均返回 403 且不调用 DAL", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });

    await expect(
      callProc(apiKeys.create, { name: "组织 Key", configId: "organization", organizationId: "org-9" }, "user"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(callProc(apiKeys.create, { name: "组织 Key", organizationId: "org-9" }, "user")).rejects.toMatchObject(
      { code: "FORBIDDEN" },
    );
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("expiresAt ISO 日期转换为 Date 传入 DAL", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockCreateApiKey.mockResolvedValue({
      key: sampleKey,
      plaintext: "otb_live_secret123",
    });

    // 相对日期：120 天后（落在 90~365 天档位区间内，避免用例会随日期漂移失效）
    const future = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
    await callProc(apiKeys.create, { name: "测试", expiresAt: future }, "user");
    const arg = mockCreateApiKey.mock.calls[0]?.[0] as { expiresAt: Date | null };
    expect(arg.expiresAt).toBeInstanceOf(Date);
    const days = ((arg.expiresAt?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(118);
    expect(days).toBeLessThan(121);
  });

  it("expiresAt 不可解析 → 400（不落库）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });

    await expect(callProc(apiKeys.create, { name: "测试", expiresAt: "not-a-date" }, "user")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("过期档位外（<90 天）→ 400（与服务端 minExpiresIn 对齐，不等插件报错）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });

    const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await expect(callProc(apiKeys.create, { name: "测试", expiresAt: soon }, "user")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });
});

describe("apiKeys.revoke（本人/权限双路径）", () => {
  it("无权限角色吊销本人 Key 成功（先查归属再吊销）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockHasPermission.mockResolvedValue(false);
    mockGetApiKeyById.mockResolvedValue(sampleKey);
    mockRevokeApiKey.mockResolvedValue(true);

    await expect(callProc(apiKeys.revoke, { id: "k1" }, "user")).resolves.toEqual({
      id: "k1",
      revoked: true,
    });
    expect(mockHasPermission).toHaveBeenCalledWith("user", "api-keys.revoke");
    expect(mockGetApiKeyById).toHaveBeenCalledWith("k1", "u1");
  });

  it("无权限角色吊销他人 Key → 404 模糊（不泄露存在性）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockHasPermission.mockResolvedValue(false);
    mockGetApiKeyById.mockResolvedValue(null);

    await expect(callProc(apiKeys.revoke, { id: "k9" }, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });

  it("有 api-keys.revoke 权限时跳过归属查询直接吊销", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockHasPermission.mockResolvedValue(true);
    mockRevokeApiKey.mockResolvedValue(true);

    await expect(callProc(apiKeys.revoke, { id: "k1" }, "admin")).resolves.toEqual({
      id: "k1",
      revoked: true,
    });
    expect(mockGetApiKeyById).not.toHaveBeenCalled();
  });

  it("已吊销/不存在 → 404 模糊", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockHasPermission.mockResolvedValue(true);
    mockRevokeApiKey.mockResolvedValue(false);

    await expect(callProc(apiKeys.revoke, { id: "gone" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("未登录 → 401", async () => {
    await expect(callProc(apiKeys.revoke, { id: "k1" }, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});

describe("apiKeys.delete（#135 本人/权限双路径）", () => {
  it("无权限角色删除本人已吊销 Key 成功（DAL 叠加归属过滤）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockHasPermission.mockResolvedValue(false);
    mockDeleteRevokedApiKey.mockResolvedValue(true);

    await expect(callProc(apiKeys.delete, { id: "k1" }, "user")).resolves.toBeUndefined();
    expect(mockDeleteRevokedApiKey).toHaveBeenCalledWith("k1", "u1");
    // #127：单次写操作恰好 1 条审计
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("无权限角色删除他人 Key → 404 模糊（DAL 归属过滤未命中）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockHasPermission.mockResolvedValue(false);
    mockDeleteRevokedApiKey.mockResolvedValue(false);

    await expect(callProc(apiKeys.delete, { id: "k9" }, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("有 api-keys.revoke 权限时删除任意已吊销 Key（无归属过滤）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockHasPermission.mockResolvedValue(true);
    mockDeleteRevokedApiKey.mockResolvedValue(true);

    await expect(callProc(apiKeys.delete, { id: "k2" }, "admin")).resolves.toBeUndefined();
    expect(mockDeleteRevokedApiKey).toHaveBeenCalledWith("k2");
  });

  it("未吊销 Key → 404 模糊（DAL status 过滤未命中，特权路径同样）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockHasPermission.mockResolvedValue(true);
    mockDeleteRevokedApiKey.mockResolvedValue(false);

    await expect(callProc(apiKeys.delete, { id: "k-active" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("apiKeys.adminList（Admin 全平台列表）", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(apiKeys.adminList, {}, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("无 api-keys.view 权限 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockHasPermission.mockResolvedValue(false);

    await expect(callProc(apiKeys.adminList, {}, "user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("默认分页：DAL 收 {page:1,pageSize:20,search:null}，DTO 序列化 ISO 并透传归属", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockHasPermission.mockResolvedValue(true);
    mockPageApiKeysForAdmin.mockResolvedValue({
      items: [
        {
          ...sampleKey,
          id: "p1",
          name: "opb_ab12",
          prefix: "opb_ab12",
          status: "revoked",
          revokedAt: new Date("2026-02-03T00:00:00.000Z"),
          createdAt: new Date("2026-02-01T00:00:00.000Z"),
          configId: "organization",
          referenceId: "org-9",
          createdBy: "creator-1",
          organizationId: "org-9",
          organizationName: "华东研发中心",
          owner: { id: "creator-1", name: "张三", email: "zhangsan@example.com" },
        },
        {
          ...sampleKey,
          id: "k1",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          configId: "default",
          referenceId: "legacy-user",
          createdBy: null,
          organizationId: null,
          organizationName: null,
          owner: null,
        },
      ],
      total: 2,
      capped: false,
    } as never);

    const out = await callProc(apiKeys.adminList, {}, "admin");

    expect(mockPageApiKeysForAdmin).toHaveBeenCalledWith({ page: 1, pageSize: 20, search: null });
    expect(out.total).toBe(2);
    expect(out.capped).toBe(false);
    expect(out.items.map((key) => key.id)).toEqual(["p1", "k1"]);
    expect(out.items[0]).toEqual({
      id: "p1",
      name: "opb_ab12",
      prefix: "opb_ab12",
      status: "revoked",
      createdVia: "manual",
      lastUsedAt: null,
      expiresAt: null,
      createdAt: "2026-02-01T00:00:00.000Z",
      revokedAt: "2026-02-03T00:00:00.000Z",
      configId: "organization",
      referenceId: "org-9",
      createdBy: "creator-1",
      organizationId: "org-9",
      organizationName: "华东研发中心",
      owner: { id: "creator-1", name: "张三", email: "zhangsan@example.com" },
    });
    // 缺少 metadata.createdBy 的组织 Key 保留 null，由 UI 展示「创建人未知」
    expect(out.items[1]).toMatchObject({ configId: "default", createdBy: null, owner: null });
    for (const key of out.items) {
      const fields = Object.keys(key);
      expect(fields).not.toContain("keyHash");
      expect(fields).not.toContain("key");
      expect(fields).not.toContain("plaintext");
    }
  });

  it("显式分页与搜索透传 DAL，capped 原样返回", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockHasPermission.mockResolvedValue(true);
    mockPageApiKeysForAdmin.mockResolvedValue({ items: [], total: 0, capped: true } as never);

    const out = await callProc(apiKeys.adminList, { page: 3, pageSize: 50, search: "华东" }, "admin");

    expect(mockPageApiKeysForAdmin).toHaveBeenCalledWith({ page: 3, pageSize: 50, search: "华东" });
    expect(out).toEqual({ items: [], total: 0, capped: true });
  });

  it("assertKeyScope：session 通道直通 / api-key 子集命中放行 / 缺失 403", () => {
    // session 通道：不做 Key 作用域收敛
    expect(() => assertKeyScope(mkContext("admin") as never, "api-keys.view")).not.toThrow();
    // api-key 通道：子集命中放行
    expect(() =>
      assertKeyScope(
        { ...mkContext("admin"), authType: "api-key", keyPermissions: { cp: ["api-keys.view"] } } as never,
        "api-keys.view",
      ),
    ).not.toThrow();
    // api-key 通道：子集未声明该权限 → 403
    expect(() =>
      assertKeyScope(
        { ...mkContext("admin"), authType: "api-key", keyPermissions: { cp: ["api-keys.create"] } } as never,
        "api-keys.view",
      ),
    ).toThrow();
    // 旧 Key（keyPermissions 缺失/null）→ 不得绕过（Phase 7 fail-closed）
    expect(() =>
      assertKeyScope({ ...mkContext("admin"), authType: "api-key", keyPermissions: null } as never, "api-keys.view"),
    ).toThrow();
    // 显式通配 * → 放行
    expect(() =>
      assertKeyScope(
        { ...mkContext("admin"), authType: "api-key", keyPermissions: { cp: ["*"] } } as never,
        "api-keys.view",
      ),
    ).not.toThrow();
  });
});
