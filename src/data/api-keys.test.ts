/**
 * API Key 数据访问层测试（A-15 单一事实源 + A-14 归属解析 + A-26 双读窗口 + A-48 级联）
 *
 * 覆盖：
 * - createApiKey：官方插件签发（服务端调用）、明文仅返回一次、metadata 记签发人/来源、
 *   插件不可用或无返回行时抛错
 * - listApiKeysByUser / listPluginApiKeysByUser：两表读取
 * - getApiKeyById：插件行优先、legacy 兜底、越权 null、DTO 不含 keyHash
 * - revokeApiKey：插件行（本人 → 官方端点；越权/降级 → DAL）、已失效返回 false、legacy 兜底
 * - deleteRevokedApiKey：仅已失效可删、归属过滤、插件优先
 * - resolveCreatorPermissionPoints / resolveOrganizationApiKeyActor（A-14/A-15）
 * - listEnabledPluginApiKeyIds / disablePluginApiKeys / revokeApiKeysByUser /
 *   readApiKeyCreatedBy（A-48）
 *
 * @remarks 通过 mock.module 隔离数据库与 auth 实例，仅断言外部行为（参数传递、返回结构）。
 * mock.module 必须在被测模块静态导入前声明（bun 测试加载边界）。
 */
import { beforeEach, describe, it, expect, mock } from "bun:test";

mock.module("server-only", () => ({}));

/** 官方 createApiKey 端点 mock（返回行含明文 key） */
const mockCreateEndpoint = mock(async (): Promise<unknown> => null);
/** 官方 updateApiKey 端点 mock */
const mockUpdateEndpoint = mock(async (): Promise<unknown> => ({ id: "p1" }));
mock.module("@/lib/auth", () => ({
  auth: { api: { createApiKey: mockCreateEndpoint, updateApiKey: mockUpdateEndpoint } },
}));

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

/** 构造链式 db 查询 mock */
function chainMock(overrides: { select?: unknown } = {}) {
  const chain = {
    select: overrides.select ? () => overrides.select : () => chain,
    from: () => chain,
    where: () => chain,
    limit: () => chain,
    orderBy: () => chain,
    returning: () => [],
  };
  return chain;
}

beforeEach(() => {
  selectMock.mockReset();
  insertMock.mockReset();
  updateMock.mockReset();
  deleteMock.mockReset();
  mockCreateEndpoint.mockReset();
  mockUpdateEndpoint.mockReset();
  mockUpdateEndpoint.mockResolvedValue({ id: "p1" });

  selectMock.mockImplementation(() => chainMock());
  insertMock.mockImplementation(() => chainMock());
  updateMock.mockImplementation(() => chainMock());
  deleteMock.mockImplementation(() => chainMock());
  mock.module("@/db", () => ({
    db: {
      select: selectMock,
      insert: insertMock,
      update: updateMock,
      delete: deleteMock,
    },
  }));
});

/**
 * 预置后续 select 查询的返回行（顺序与查询顺序一致）。
 *
 * 链式对象每个方法都返回自身且可 await：兼容 select().from().where().limit()、
 * select().from().orderBy().limit()、select().from().where() 三种终端形态。
 * @param rowSets - 每个查询返回的行数组
 */
function queueSelect(...rowSets: unknown[][]) {
  for (const rows of rowSets) {
    const chain: Record<string, unknown> = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      leftJoin: () => chain,
      limit: () => chain,
      offset: () => chain,
      returning: () => rows,
      // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
      then: (resolve: (value: unknown[]) => void) => resolve(rows),
    };
    selectMock.mockImplementationOnce(() => chain as never);
  }
}

// ─── 测试数据 ───────────────────────────────────────

const legacyRow = {
  id: "key-123",
  userId: "user-1",
  name: "生产环境",
  prefix: "otb_live_abcd",
  keyHash: "abc123def456",
  lastUsedAt: null,
  expiresAt: null,
  status: "active",
  createdVia: "manual",
  createdAt: new Date("2026-08-01"),
  revokedAt: null,
};

/** better-auth apikey 插件行 */
function pluginRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    configId: "default",
    name: "CI Key",
    start: "cp_liv",
    prefix: "cp_live_",
    referenceId: "user-1",
    key: "hashed-key-should-not-leak",
    enabled: true,
    rateLimitEnabled: true,
    rateLimitTimeWindow: 60_000,
    rateLimitMax: 100,
    requestCount: 0,
    remaining: null,
    refillAmount: null,
    refillInterval: null,
    lastRefillAt: null,
    lastRequest: null,
    expiresAt: null,
    createdAt: new Date("2026-09-01"),
    updatedAt: new Date("2026-09-02"),
    permissions: null,
    metadata: JSON.stringify({ createdBy: "user-1", createdVia: "manual" }),
    ...overrides,
  };
}

/** 从 drizzle SQL 对象中提取绑定参数值（用于断言筛选条件） */
function extractSqlParams(value: unknown): unknown[] {
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (node === null) return;
    // drizzle 可能将参数作为裸字符串/布尔/数字块放入 queryChunks
    if (typeof node === "string" || typeof node === "boolean" || typeof node === "number") {
      params.push(node);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node as { queryChunks?: unknown; value?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (
      obj.value !== undefined &&
      !Array.isArray(obj.value) &&
      ["string", "boolean", "number"].includes(typeof obj.value)
    ) {
      params.push(obj.value);
    }
  };
  walk(value);
  return params;
}

import {
  deleteRevokedApiKey,
  disablePluginApiKeys,
  getApiKeyById,
  listApiKeysByUser,
  listEnabledPluginApiKeyIds,
  listOrganizationApiKeysByCreator,
  listPluginApiKeysByUser,
  pluginToDTO,
  readApiKeyCreatedBy,
  deleteApiKeysByUser,
  resolveCreatorPermissionPoints,
  resolveOrganizationApiKeyActor,
  revokeApiKeysByUser,
  revokeApiKey,
} from "./api-keys";

/** 读取 orderBy SQL 的列名与方向（drizzle 内部结构无公开类型，按需窄化） */
function orderColumns(sql: unknown): [string | undefined, string | undefined] {
  if (typeof sql !== "object" || sql === null || !("queryChunks" in sql)) {
    return [undefined, undefined];
  }
  const { queryChunks } = sql;
  if (!Array.isArray(queryChunks)) return [undefined, undefined];
  const chunks: unknown[] = queryChunks;
  const column = chunks
    .filter(
      (chunk): chunk is { name: string } =>
        typeof chunk === "object" && chunk !== null && "name" in chunk && typeof chunk.name === "string",
    )
    .map((chunk) => chunk.name)[0];
  const direction = chunks
    .flatMap((chunk) => {
      if (typeof chunk !== "object" || chunk === null || !("value" in chunk)) return [];
      return Array.isArray(chunk.value) ? chunk.value : [];
    })
    .map((value) => String(value).trim())
    .find((value) => value === "asc" || value === "desc");
  return [column, direction];
}

describe("列表读取（插件为单一事实源 + A-26 legacy 双读）", () => {
  it("listApiKeysByUser 返回 legacy 行（DTO 不含 keyHash）", async () => {
    queueSelect([legacyRow]);
    const rows = await listApiKeysByUser("user-1");
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe("key-123");
    expect("keyHash" in (rows[0] ?? {})).toBe(false);
  });

  it("listApiKeysByUser 排序缺省 createdAt desc，显式排序透传 orderBy", async () => {
    const orderArgs: unknown[] = [];
    const captureOrder = (rows: unknown[]) =>
      ({
        from: () => ({
          where: () => ({
            orderBy: (sql: unknown) => {
              orderArgs.push(sql);
              return rows;
            },
          }),
        }),
      }) as never;

    selectMock.mockImplementationOnce(() => captureOrder([legacyRow]));
    await listApiKeysByUser("user-1");
    expect(orderColumns(orderArgs[0])).toEqual(["created_at", "desc"]);

    selectMock.mockImplementationOnce(() => captureOrder([legacyRow]));
    await listApiKeysByUser("user-1", { field: "name", direction: "asc" });
    expect(orderColumns(orderArgs[1])).toEqual(["name", "asc"]);
  });

  it("listPluginApiKeysByUser 按 referenceId + default 配置读取并映射 DTO", async () => {
    const captured: unknown[] = [];
    selectMock.mockImplementationOnce(() => ({
      from: () => ({
        where: (sql: unknown) => {
          captured.push(extractSqlParams(sql));
          return { orderBy: () => [pluginRow()] };
        },
      }),
    }));

    const rows = await listPluginApiKeysByUser("user-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "p1", name: "CI Key", prefix: "cp_liv", status: "active" });
    expect(captured[0]).toEqual(["user-1", "default"]);
  });

  it("listOrganizationApiKeysByCreator 仅返回本人签发的组织 Key", async () => {
    queueSelect([
      pluginRow({ id: "p-mine", configId: "organization", referenceId: "org-9" }),
      pluginRow({
        id: "p-other",
        configId: "organization",
        referenceId: "org-9",
        metadata: JSON.stringify({ createdBy: "user-2" }),
      }),
      pluginRow({ id: "p-default" }),
    ]);

    const rows = await listOrganizationApiKeysByCreator("user-1");
    expect(rows.map((row) => row.id)).toEqual(["p-mine"]);
  });
});

describe("getApiKeyById / revokeApiKey / deleteRevokedApiKey（插件优先）", () => {
  it("getApiKeyById 命中插件行 → 返回 DTO（越权时插件行不命中）", async () => {
    queueSelect([pluginRow()]);
    const key = await getApiKeyById("p1", "user-1");
    expect(key).toMatchObject({ id: "p1", prefix: "cp_liv" });

    // 越权：插件行存在但归属人与签发人均不匹配 → null（不再回落到 legacy 同 id 行）
    queueSelect([pluginRow({ id: "p2", referenceId: "user-1" })]);
    expect(await getApiKeyById("p2", "other-user")).toBeNull();
  });

  it("getApiKeyById 允许组织 Key 签发人读取（metadata.createdBy）", async () => {
    queueSelect([
      pluginRow({
        configId: "organization",
        referenceId: "org-9",
        metadata: JSON.stringify({ createdBy: "user-1" }),
      }),
    ]);
    const key = await getApiKeyById("p1", "user-1");
    expect(key).toMatchObject({ id: "p1" });
  });

  it("getApiKeyById 插件未命中时回落 legacy 行", async () => {
    queueSelect([], [legacyRow]);
    const key = await getApiKeyById("key-123", "user-1");
    expect(key).toMatchObject({ id: "key-123", prefix: "otb_live_abcd" });
  });

  it("revokeApiKey 本人插件行走官方端点吊销", async () => {
    queueSelect([pluginRow()]);
    await expect(revokeApiKey("p1", "user-1")).resolves.toBe(true);
    expect(mockUpdateEndpoint).toHaveBeenCalledWith({
      body: { keyId: "p1", userId: "user-1", enabled: false },
    });
  });

  it("revokeApiKey 官方端点失败 → 降级 DAL 直写", async () => {
    mockUpdateEndpoint.mockRejectedValueOnce(new Error("越权"));
    queueSelect([pluginRow()]);
    updateMock.mockImplementationOnce(
      () =>
        ({
          set: () => ({ where: () => ({ returning: () => [{ id: "p1" }] }) }),
        }) as never,
    );
    await expect(revokeApiKey("p1", "user-1")).resolves.toBe(true);
  });

  it("revokeApiKey 特权路径（无 actor）直接 DAL 失效；已失效返回 false", async () => {
    queueSelect([pluginRow()]);
    updateMock.mockImplementationOnce(
      () =>
        ({
          set: () => ({ where: () => ({ returning: () => [{ id: "p1" }] }) }),
        }) as never,
    );
    await expect(revokeApiKey("p1")).resolves.toBe(true);
    expect(mockUpdateEndpoint).not.toHaveBeenCalled();

    queueSelect([pluginRow({ enabled: false })]);
    await expect(revokeApiKey("p1", "user-1")).resolves.toBe(false);
  });

  it("revokeApiKey 插件未命中时回落 legacy（仅 active 生效）", async () => {
    queueSelect([]);
    updateMock.mockImplementationOnce(
      () =>
        ({
          set: () => ({ where: () => ({ returning: () => [{ ...legacyRow, status: "revoked" }] }) }),
        }) as never,
    );
    await expect(revokeApiKey("key-123")).resolves.toBe(true);
  });

  it("deleteRevokedApiKey 命中插件失效行即删除", async () => {
    deleteMock.mockImplementationOnce(
      () =>
        ({
          where: () => ({ returning: () => [{ id: "p1" }] }),
        }) as never,
    );
    await expect(deleteRevokedApiKey("p1", "user-1")).resolves.toBe(true);
  });

  it("deleteRevokedApiKey 插件未命中时回落 legacy；无 userId 为特权全库语义", async () => {
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [] }) }) as never);
    deleteMock.mockImplementationOnce(
      () =>
        ({
          where: () => ({ returning: () => [{ ...legacyRow, status: "revoked" }] }),
        }) as never,
    );
    await expect(deleteRevokedApiKey("key-123", "user-1")).resolves.toBe(true);

    const captured: unknown[] = [];
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [] }) }) as never);
    deleteMock.mockImplementationOnce(
      () =>
        ({
          where: (sql: unknown) => {
            captured.push(extractSqlParams(sql));
            return { returning: () => [{ ...legacyRow, status: "revoked" }] };
          },
        }) as never,
    );
    await expect(deleteRevokedApiKey("key-123")).resolves.toBe(true);
    // 特权路径条件不含 userId
    expect((captured[0] as unknown[]).filter((v) => v === "user-1")).toHaveLength(0);
  });

  it("deleteRevokedApiKey 未吊销/不存在返回 false", async () => {
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [] }) }) as never);
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [] }) }) as never);
    await expect(deleteRevokedApiKey("ghost", "user-1")).resolves.toBe(false);
  });
});

describe("pluginToDTO（插件行 → 统一 DTO）", () => {
  it("enabled=false 映射 revoked，revokedAt 取 updatedAt", () => {
    const dto = pluginToDTO(pluginRow({ enabled: false }) as never);
    expect(dto.status).toBe("revoked");
    expect(dto.revokedAt).toEqual(new Date("2026-09-02"));
  });

  it("createdVia 非 api 时一律归一 manual", () => {
    const dto = pluginToDTO(pluginRow({ metadata: JSON.stringify({ createdBy: "user-1" }) }) as never);
    expect(dto.createdVia).toBe("manual");
  });

  it("metadata 非法 JSON 不抛错（安全回落）", () => {
    expect(pluginToDTO(pluginRow({ metadata: "{bad" }) as never).createdVia).toBe("manual");
  });

  it("name 缺失时回落 start/prefix/id", () => {
    expect(pluginToDTO(pluginRow({ name: null, start: "st" }) as never).name).toBe("st");
    expect(pluginToDTO(pluginRow({ name: null, start: null, prefix: "pf" }) as never).name).toBe("pf");
    expect(pluginToDTO(pluginRow({ name: null, start: null, prefix: null }) as never).name).toBe("p1");
  });
});

describe("插件表单源支撑：A-14 / A-15 / A-48", () => {
  describe("resolveCreatorPermissionPoints（A-15 生成期子集）", () => {
    it("admin → 全集", async () => {
      queueSelect([{ role: "admin", banned: false }]);
      const points = await resolveCreatorPermissionPoints("user-1", ["users.view", "uploads.access"]);
      expect(points).toEqual(["users.view", "uploads.access"]);
    });

    it("被封禁用户 → 空集（fail-closed）", async () => {
      queueSelect([{ role: "admin", banned: true }]);
      expect(await resolveCreatorPermissionPoints("user-1", ["users.view"])).toEqual([]);
    });

    it("用户不存在 → 空集", async () => {
      queueSelect([]);
      expect(await resolveCreatorPermissionPoints("ghost", ["users.view"])).toEqual([]);
    });

    it("自定义角色 → roles.permissions ∩ 全集，且去重", async () => {
      queueSelect(
        [{ role: "ops", banned: false }],
        [{ permissions: ["users.view", "users.view", "audit.view"], enabled: true }],
      );
      expect(await resolveCreatorPermissionPoints("user-1", ["users.view", "audit.view"])).toEqual([
        "users.view",
        "audit.view",
      ]);
    });

    it("角色缺失 → 空集", async () => {
      queueSelect([{ role: "ghost-role", banned: false }], []);
      expect(await resolveCreatorPermissionPoints("user-1", ["users.view"])).toEqual([]);
    });

    it("角色已禁用 → 空集（v2.2 禁用即时失效口径）", async () => {
      queueSelect([{ role: "ops", banned: false }], [{ permissions: ["users.view"], enabled: false }]);
      expect(await resolveCreatorPermissionPoints("user-1", ["users.view"])).toEqual([]);
    });

    it("role 列为 null 时按 user 处理", async () => {
      queueSelect([{ role: null, banned: false }], [{ permissions: ["dashboard.view"], enabled: true }]);
      expect(await resolveCreatorPermissionPoints("user-1", ["dashboard.view"])).toEqual(["dashboard.view"]);
    });
  });

  describe("resolveOrganizationApiKeyActor（A-14 组织 + 成员 + 角色）", () => {
    it("组织不存在 → org-not-found", async () => {
      queueSelect([]);
      expect(await resolveOrganizationApiKeyActor("org-9", null)).toEqual({
        status: "org-not-found",
      });
    });

    it("createdBy 仍是 owner → ok", async () => {
      queueSelect(
        [{ id: "org-9" }],
        [
          { userId: "user-1", role: "owner" },
          { userId: "user-2", role: "member" },
        ],
      );
      expect(await resolveOrganizationApiKeyActor("org-9", "user-1")).toEqual({
        status: "ok",
        userId: "user-1",
        role: "owner",
      });
    });

    it("createdBy 已被移出组织 → member-required（非成员拒绝）", async () => {
      queueSelect([{ id: "org-9" }], [{ userId: "user-2", role: "owner" }]);
      expect(await resolveOrganizationApiKeyActor("org-9", "user-gone")).toEqual({
        status: "member-required",
      });
    });

    it("createdBy 是成员但角色不足（member）→ member-required", async () => {
      queueSelect([{ id: "org-9" }], [{ userId: "user-1", role: "member" }]);
      expect(await resolveOrganizationApiKeyActor("org-9", "user-1")).toEqual({
        status: "member-required",
      });
    });

    it("createdBy 未知 → 取 owner；仅 admin 时取 admin", async () => {
      queueSelect(
        [{ id: "org-9" }],
        [
          { userId: "user-2", role: "member" },
          { userId: "user-1", role: "owner" },
        ],
      );
      expect(await resolveOrganizationApiKeyActor("org-9", null)).toMatchObject({ userId: "user-1" });

      queueSelect(
        [{ id: "org-9" }],
        [
          { userId: "user-3", role: "admin" },
          { userId: "user-2", role: "member" },
        ],
      );
      expect(await resolveOrganizationApiKeyActor("org-9", null)).toMatchObject({
        userId: "user-3",
        role: "admin",
      });
    });

    it("零成员组织（A-02 壳组织）→ member-required", async () => {
      queueSelect([{ id: "org-9" }], []);
      expect(await resolveOrganizationApiKeyActor("org-9", null)).toEqual({
        status: "member-required",
      });
    });

    it("逗号连接多角色行按角色集合匹配", async () => {
      queueSelect([{ id: "org-9" }], [{ userId: "user-1", role: "member, admin" }]);
      expect(await resolveOrganizationApiKeyActor("org-9", "user-1")).toMatchObject({
        status: "ok",
        userId: "user-1",
      });
    });
  });

  it("listEnabledPluginApiKeyIds 返回启用行 ID 列表", async () => {
    queueSelect([{ id: "k1" }, { id: "k2" }]);
    expect(await listEnabledPluginApiKeyIds("user-1", "default")).toEqual(["k1", "k2"]);
  });

  describe("disablePluginApiKeys（A-48 级联失效）", () => {
    it("无 createdBy 限定时整批失效", async () => {
      queueSelect([
        { id: "k1", metadata: null },
        { id: "k2", metadata: null },
      ]);
      updateMock.mockImplementationOnce(
        () =>
          ({
            set: () => ({ where: () => ({ returning: () => [{ id: "k1" }, { id: "k2" }] }) }),
          }) as never,
      );
      await expect(disablePluginApiKeys({ configId: "organization" })).resolves.toBe(2);
    });

    it("createdBy 过滤：仅失效该签发人的行；无命中不写库", async () => {
      queueSelect([
        { id: "k1", metadata: JSON.stringify({ createdBy: "user-1" }) },
        { id: "k2", metadata: JSON.stringify({ createdBy: "user-2" }) },
      ]);
      const setMock = mock(() => ({ where: () => ({ returning: () => [{ id: "k1" }] }) }));
      updateMock.mockImplementationOnce(() => ({ set: setMock }) as never);
      await expect(
        disablePluginApiKeys({ configId: "organization", referenceId: "org-9", createdBy: "user-1" }),
      ).resolves.toBe(1);
      expect(setMock).toHaveBeenCalledTimes(1);

      queueSelect([{ id: "k3", metadata: JSON.stringify({ createdBy: "user-9" }) }]);
      await expect(disablePluginApiKeys({ configId: "organization", createdBy: "user-1" })).resolves.toBe(0);
    });

    it("referenceId 限定时并入查询条件", async () => {
      const captured: unknown[] = [];
      selectMock.mockImplementationOnce(() => ({
        from: () => ({
          where: (sql: unknown) => {
            captured.push(extractSqlParams(sql));
            // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
            return { then: (resolve: (v: unknown[]) => void) => resolve([]) };
          },
        }),
      }));
      await expect(disablePluginApiKeys({ configId: "organization", referenceId: "org-9" })).resolves.toBe(0);
      expect(captured[0]).toContain("org-9");
    });
  });

  it("revokeApiKeysByUser 返回吊销行数", async () => {
    updateMock.mockImplementationOnce(
      () =>
        ({
          set: () => ({ where: () => ({ returning: () => [{ id: "k1" }, { id: "k2" }] }) }),
        }) as never,
    );
    await expect(revokeApiKeysByUser("user-1")).resolves.toBe(2);
  });

  describe("readApiKeyCreatedBy", () => {
    it("合法 JSON → createdBy", () => {
      expect(readApiKeyCreatedBy(JSON.stringify({ createdBy: "user-1" }))).toBe("user-1");
    });

    it("null / 坏 JSON / 非对象 / 缺字段 / 非字符串值 → null", () => {
      expect(readApiKeyCreatedBy(null)).toBeNull();
      expect(readApiKeyCreatedBy("{not-json")).toBeNull();
      expect(readApiKeyCreatedBy("[]")).toBeNull();
      expect(readApiKeyCreatedBy("{}")).toBeNull();
      expect(readApiKeyCreatedBy(JSON.stringify({ createdBy: 42 }))).toBeNull();
    });
  });
});

describe("deleteApiKeysByUser（A-48 账号删除级联）", () => {
  it("并行删除插件表与 legacy 表并返回总行数", async () => {
    deleteMock.mockImplementationOnce(
      () => ({ where: () => ({ returning: () => [{ id: "p1" }, { id: "p2" }] }) }) as never,
    );
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [{ id: "l1" }] }) }) as never);

    await expect(deleteApiKeysByUser("user-9")).resolves.toBe(3);
    expect(deleteMock).toHaveBeenCalledTimes(2);
  });

  it("无 Key 时返回 0（两表均空）", async () => {
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [] }) }) as never);
    deleteMock.mockImplementationOnce(() => ({ where: () => ({ returning: () => [] }) }) as never);
    await expect(deleteApiKeysByUser("user-empty")).resolves.toBe(0);
  });
});
