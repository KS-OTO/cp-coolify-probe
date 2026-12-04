/**
 * OAuth 提供方数据访问层测试
 *
 * 用户故事：作为管理员，我配置的 OAuth 提供方需要被管理页（脱敏 DTO）、登录页
 * （公开列表）与 better-auth 初始化（解密 clientSecret）三条通道正确读取。
 *
 * - getPublicOAuthProviders：仅返回 enabled=true 且按 sortOrder 排序；60s TTL 缓存生效；
 *   构建期（NEXT_PHASE=phase-production-build）DB 不可达降级为空列表且不缓存失败结果
 * - getOAuthProviderByProviderId：按 provider_id 返回脱敏 DTO；不存在返回 null
 * - getProviderDecisionConfig：判定配置含 roleClaim 归一化与 uniqueFields 兜底；不存在返回 null
 * - listOAuthProviders：返回脱敏 DTO（clientSecretMasked === "***" 且无明文 clientSecret 字段）
 * - createOAuthProvider：用 nanoid 生成 id 并加密 clientSecret；未返回行时抛错
 * - getActiveOAuthProviders：解密后返回明文 clientSecret；缓存命中不重复查询；密文格式非法时抛错
 * - updateOAuthProvider：传入新 clientSecret 时加密存储；未命中行时抛错
 * - deleteOAuthProvider：按 id 调用 delete
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为（参数传递、返回结构）
 * - 加密使用真实 crypto.subtle（happy-dom 提供 Node webcrypto），依赖 BETTER_AUTH_SECRET
 */
import { describe, it, expect, mock, beforeEach, afterAll, setSystemTime, spyOn } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

// 加密密钥：AES-256 派生所需，长度需 >= 32 字符

import { oauthProviders } from "@/db/schema/oauth-providers";

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
    $count: mock(),
  },
}));

// select 链：select().from().where() 之后可能是 orderBy 或 limit 终端
const fromMock = mock();
const whereMock = mock();
const orderByMock = mock(async () => []);
const limitMock = mock(async () => []);
selectMock.mockReturnValue({ from: fromMock });
fromMock.mockReturnValue({ where: whereMock, orderBy: orderByMock });
whereMock.mockReturnValue({ orderBy: orderByMock, limit: limitMock });

// insert 链：insert().values().returning()
const valuesMock = mock();
const returningMock = mock(async () => []);
let capturedValues: Record<string, unknown> = {};
valuesMock.mockImplementation((values: Record<string, unknown>) => {
  capturedValues = values;
  return { returning: returningMock };
});
insertMock.mockReturnValue({ values: valuesMock });

// update 链：update().set().where().returning()
const setMock = mock();
const updateWhereMock = mock();
const updateReturningMock = mock(async () => []);
setMock.mockReturnValue({ where: updateWhereMock });
updateWhereMock.mockReturnValue({ returning: updateReturningMock });
updateMock.mockReturnValue({ set: setMock });

// delete 链：delete().where()
const deleteWhereMock = mock(async () => undefined);
deleteMock.mockReturnValue({ where: deleteWhereMock });

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const {
  getPublicOAuthProviders,
  getOAuthProviderByProviderId,
  getProviderDecisionConfig,
  getActiveOAuthProviders,
  listOAuthProviders,
  getOAuthProviderById,
  createOAuthProvider,
  updateOAuthProvider,
  deleteOAuthProvider,
} = await import("./oauth-providers");

/** 被测模块写入 globalThis 的 TTL 缓存槽（每个用例前清空，避免跨用例串味） */
const cacheSlots = globalThis as unknown as {
  __publicOAuthProviders?: { value: unknown[]; expiresAt: number };
  __activeOAuthProviders?: { value: unknown[]; expiresAt: number };
};

/** 缓存 TTL（与源码同口径）：60s */
const CACHE_TTL_MS = 60_000;

/** 固定系统时间基准 */
const NOW = new Date("2026-09-14T00:00:00.000Z");

/** 公开列表缓存命中后应返回的值 */
const publicCacheValue = [{ providerId: "cached", name: "缓存源", icon: null, sortOrder: 9 }];

afterAll(() => {
  setSystemTime();
});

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

/** 构造一个完整的 OAuthProvider 表行 */
function makeRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "p_google",
    providerId: "google",
    name: "Google",
    type: "oidc",
    clientId: "client-id-1",
    clientSecret: "enc-placeholder",
    discoveryUrl: "https://accounts.google.com/.well-known/openid-configuration",
    authorizationUrl: null,
    tokenUrl: null,
    userinfoUrl: null,
    scopes: ["openid", "profile", "email"],
    pkce: true,
    enabled: true,
    icon: "GoogleOutlined",
    sortOrder: 1,
    // v2.2 角色能力声明与唯一字段 / v2.2.5 角色来源
    supportsRoles: true,
    defaultLocalRole: null,
    uniqueFields: ["email"],
    duplicatePolicy: "reject",
    roleClaim: "roles",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

/** 创建 OAuth 提供方的合法入参 */
const validInput = {
  providerId: "google",
  name: "Google",
  type: "oidc" as const,
  clientId: "client-id-1",
  discoveryUrl: "https://accounts.google.com/.well-known/openid-configuration",
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  scopes: ["openid", "profile", "email"],
  pkce: true,
  enabled: true,
  icon: "GoogleOutlined",
  sortOrder: 1,
};

beforeEach(() => {
  selectMock.mockClear();
  insertMock.mockClear();
  updateMock.mockClear();
  deleteMock.mockClear();
  fromMock.mockClear();
  whereMock.mockClear();
  orderByMock.mockClear();
  limitMock.mockClear();
  valuesMock.mockClear();
  returningMock.mockClear();
  setMock.mockClear();
  updateWhereMock.mockClear();
  updateReturningMock.mockClear();
  deleteWhereMock.mockClear();
  capturedValues = {};
  // TTL 缓存槽与被固定时间需逐用例重置（缓存命中/失效用例依赖干净起点）
  delete cacheSlots.__publicOAuthProviders;
  delete cacheSlots.__activeOAuthProviders;
  setSystemTime(NOW);
  // 恢复默认实现（orderBy 与 limit 均为各自链的终端）
  selectMock.mockReturnValue({ from: fromMock });
  fromMock.mockReturnValue({ where: whereMock, orderBy: orderByMock });
  whereMock.mockReturnValue({ orderBy: orderByMock, limit: limitMock });
  orderByMock.mockResolvedValue([]);
  limitMock.mockResolvedValue([]);
  valuesMock.mockImplementation((values: Record<string, unknown>) => {
    capturedValues = values;
    return { returning: returningMock };
  });
  insertMock.mockReturnValue({ values: valuesMock });
  setMock.mockReturnValue({ where: updateWhereMock });
  updateWhereMock.mockReturnValue({ returning: updateReturningMock });
  updateMock.mockReturnValue({ set: setMock });
  returningMock.mockResolvedValue([]);
  updateReturningMock.mockResolvedValue([]);
  deleteWhereMock.mockResolvedValue(undefined);
});

describe("OAuth 提供方数据访问层 (src/data/oauth-providers.ts)", () => {
  describe("getPublicOAuthProviders", () => {
    it("仅投影公开字段、筛选 enabled=true 并按 sortOrder 排序", async () => {
      const rows = [
        { providerId: "github", name: "GitHub", icon: null, sortOrder: 2 },
        { providerId: "google", name: "Google", icon: "GoogleOutlined", sortOrder: 1 },
      ];
      orderByMock.mockResolvedValue(rows);

      const result = await getPublicOAuthProviders();

      const projection = selectMock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(projection).toBeDefined();
      expect(projection).toMatchObject({
        providerId: expect.anything(),
        name: expect.anything(),
        icon: expect.anything(),
        sortOrder: expect.anything(),
      });
      expect(projection).not.toHaveProperty("clientSecret");
      expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual([true]);
      expect(orderByMock).toHaveBeenCalledWith(oauthProviders.sortOrder);
      expect(result).toEqual(rows);
    });
  });

  describe("listOAuthProviders", () => {
    it("返回脱敏 DTO：clientSecretMasked 为 *** 且不含明文 clientSecret 字段", async () => {
      orderByMock.mockResolvedValue([makeRow({ id: "p1", name: "Google" })]);

      const result = await listOAuthProviders();

      expect(orderByMock).toHaveBeenCalledWith(oauthProviders.sortOrder);
      expect(result[0]).toMatchObject({ id: "p1", name: "Google", providerId: "google" });
      expect(result[0]?.clientSecretMasked).toBe("***");
      expect(result[0]).not.toHaveProperty("clientSecret");
    });
  });

  describe("getOAuthProviderById", () => {
    it("存在时返回脱敏 DTO", async () => {
      limitMock.mockResolvedValue([makeRow({ id: "p1" })]);

      const result = await getOAuthProviderById("p1");

      expect(limitMock).toHaveBeenCalledWith(1);
      expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual(["p1"]);
      expect(result).not.toBeNull();
      expect(result).toMatchObject({ id: "p1", providerId: "google" });
      expect(result?.clientSecretMasked).toBe("***");
      expect(result).not.toHaveProperty("clientSecret");
    });

    it("不存在时返回 null", async () => {
      limitMock.mockResolvedValue([]);

      const result = await getOAuthProviderById("missing");

      expect(result).toBeNull();
    });
  });

  describe("createOAuthProvider", () => {
    it("生成 NanoID 并加密存储 clientSecret（存储值不含明文）", async () => {
      const plaintext = "fixture-client-value-42";
      returningMock.mockImplementation(async () => [capturedValues]);

      const result = await createOAuthProvider({ ...validInput, clientSecret: plaintext });

      expect(capturedValues.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
      expect(capturedValues.providerId).toBe("google");
      expect(capturedValues.createdAt).toBeInstanceOf(Date);
      expect(capturedValues.updatedAt).toBeInstanceOf(Date);
      const stored = capturedValues.clientSecret as string;
      expect(stored).not.toBe(plaintext);
      expect(stored).not.toContain(plaintext);
      expect(stored).toMatch(/^v2\./); // v2.iv.ct（AAD 绑定 provider id）
      expect(insertMock).toHaveBeenCalledWith(oauthProviders);
      expect(returningMock).toHaveBeenCalledTimes(1);
      // 返回的 DTO 已脱敏
      expect(result.clientSecretMasked).toBe("***");
      expect(result).not.toHaveProperty("clientSecret");
    });
  });

  describe("getActiveOAuthProviders", () => {
    it("解密 clientSecret 后返回明文", async () => {
      const plaintext = "fixture-client-value-42";
      // 先用 create 捕获真实加密后的存储值
      returningMock.mockImplementation(async () => [capturedValues]);
      await createOAuthProvider({ ...validInput, clientSecret: plaintext });
      const encrypted = capturedValues.clientSecret as string;
      expect(encrypted).not.toBe(plaintext);

      // 将加密值回喂 select 返回，验证解密还原
      orderByMock.mockResolvedValue([
        makeRow({ id: capturedValues.id, providerId: "google", clientSecret: encrypted }),
      ]);

      const active = await getActiveOAuthProviders();

      expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual([true]);
      expect(active[0]).toMatchObject({ providerId: "google", clientId: "client-id-1" });
      expect(active[0]?.clientSecret).toBe(plaintext);
    });
  });

  describe("updateOAuthProvider", () => {
    it("传入新 clientSecret 时加密后存储", async () => {
      const plaintext = "fixture-client-value-xyz";
      updateReturningMock.mockResolvedValue([makeRow({ id: "p1", name: "谷歌" })]);

      const result = await updateOAuthProvider("p1", { name: "谷歌", clientSecret: plaintext });

      const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(setArg).toMatchObject({ name: "谷歌" });
      expect(setArg?.updatedAt).toBeInstanceOf(Date);
      const stored = setArg?.clientSecret as string | undefined;
      expect(stored).toBeDefined();
      expect(stored).not.toBe(plaintext);
      expect(stored).toMatch(/^v2\./);
      expect(updateMock).toHaveBeenCalledWith(oauthProviders);
      expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual(["p1"]);
      expect(result).toMatchObject({ id: "p1", name: "谷歌" });
    });

    it("未传 clientSecret 时不改动加密字段", async () => {
      updateReturningMock.mockResolvedValue([makeRow({ id: "p1" })]);

      await updateOAuthProvider("p1", { name: "谷歌" });

      const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(setArg).not.toHaveProperty("clientSecret");
      expect(setArg).toMatchObject({ name: "谷歌" });
    });
  });

  describe("deleteOAuthProvider", () => {
    it("按 id 调用 delete", async () => {
      await deleteOAuthProvider("p1");

      expect(deleteMock).toHaveBeenCalledWith(oauthProviders);
      expect(deleteWhereMock).toHaveBeenCalledTimes(1);
      expect(extractSqlParams(deleteWhereMock.mock.calls[0]?.[0])).toEqual(["p1"]);
    });
  });

  describe("getOAuthProviderByProviderId", () => {
    it("按 provider_id 返回脱敏 DTO 并映射 v2.2 扩展字段", async () => {
      limitMock.mockResolvedValue([
        makeRow({
          providerId: "casdoor",
          roleClaim: "type",
          supportsRoles: false,
          defaultLocalRole: "normal-user",
          uniqueFields: ["email", "id"],
        }),
      ]);

      const result = await getOAuthProviderByProviderId("casdoor");

      expect(extractSqlParams(whereMock.mock.calls[0]?.[0])).toEqual(["casdoor"]);
      expect(limitMock).toHaveBeenCalledWith(1);
      expect(result).toMatchObject({
        providerId: "casdoor",
        roleClaim: "type",
        supportsRoles: false,
        defaultLocalRole: "normal-user",
        uniqueFields: ["email", "id"],
        duplicatePolicy: "reject",
      });
      expect(result?.clientSecretMasked).toBe("***");
      expect(result).not.toHaveProperty("clientSecret");
    });

    it("DB 中的未知 roleClaim 归一化为 roles（OCR-M1 兜底）", async () => {
      limitMock.mockResolvedValue([makeRow({ roleClaim: "weird-value" })]);

      const result = await getOAuthProviderByProviderId("google");

      expect(result?.roleClaim).toBe("roles");
    });

    it("provider_id 不存在时返回 null", async () => {
      limitMock.mockResolvedValue([]);

      const result = await getOAuthProviderByProviderId("ghost");

      expect(result).toBeNull();
    });
  });

  describe("getProviderDecisionConfig", () => {
    it("返回判定配置（roleClaim 归一化 + 唯一字段与冲突策略）", async () => {
      limitMock.mockResolvedValue([
        {
          supportsRoles: false,
          roleClaim: "type",
          defaultLocalRole: "normal-user",
          uniqueFields: ["email", "id"],
          duplicatePolicy: "reject",
        },
      ]);

      const result = await getProviderDecisionConfig("casdoor");

      expect(result).toEqual({
        supportsRoles: false,
        roleClaim: "type",
        defaultLocalRole: "normal-user",
        uniqueFields: ["email", "id"],
        // MVP 仅 reject：DB 值不得外泄为其他策略
        duplicatePolicy: "reject",
      });
      // 投影不含凭证列（判定层无需触碰 clientSecret）
      const projection = selectMock.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(Object.keys(projection).toSorted()).toEqual([
        "defaultLocalRole",
        "duplicatePolicy",
        "roleClaim",
        "supportsRoles",
        "uniqueFields",
      ]);
    });

    it("uniqueFields 为空时兜底 ['email']，未知 roleClaim 归一化为 roles", async () => {
      limitMock.mockResolvedValue([
        {
          supportsRoles: true,
          roleClaim: null,
          defaultLocalRole: null,
          uniqueFields: null,
          duplicatePolicy: "reject",
        },
      ]);

      const result = await getProviderDecisionConfig("google");

      expect(result).toEqual({
        supportsRoles: true,
        roleClaim: "roles",
        defaultLocalRole: null,
        uniqueFields: ["email"],
        duplicatePolicy: "reject",
      });
    });

    it("provider 不存在时返回 null（判定失败关闭）", async () => {
      limitMock.mockResolvedValue([]);

      const result = await getProviderDecisionConfig("ghost");

      expect(result).toBeNull();
    });
  });

  describe("getPublicOAuthProviders（TTL 缓存与构建期降级）", () => {
    it("60s 内二次调用命中缓存，不再查询数据库", async () => {
      orderByMock.mockResolvedValue(publicCacheValue);

      const first = await getPublicOAuthProviders();
      const second = await getPublicOAuthProviders();

      expect(first).toEqual(publicCacheValue);
      expect(second).toEqual(publicCacheValue);
      expect(orderByMock).toHaveBeenCalledTimes(1);
    });

    it("超过 60s 缓存失效后重新查询", async () => {
      orderByMock.mockResolvedValue(publicCacheValue);
      await getPublicOAuthProviders();

      setSystemTime(new Date(NOW.getTime() + CACHE_TTL_MS + 1_000));
      orderByMock.mockResolvedValue([]);
      const refreshed = await getPublicOAuthProviders();

      expect(refreshed).toEqual([]);
      expect(orderByMock).toHaveBeenCalledTimes(2);
    });

    it("构建期 DB 不可达时降级为空列表并告警", async () => {
      const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
      process.env.NEXT_PHASE = "phase-production-build";
      orderByMock.mockRejectedValue(new Error("db unreachable"));

      try {
        const result = await getPublicOAuthProviders();

        expect(result).toEqual([]);
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        delete process.env.NEXT_PHASE;
        warnSpy.mockRestore();
      }
    });

    it("构建期降级不写缓存：下次调用重试查询", async () => {
      const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
      process.env.NEXT_PHASE = "phase-production-build";
      orderByMock.mockRejectedValue(new Error("db unreachable"));

      try {
        await getPublicOAuthProviders();
        await getPublicOAuthProviders();

        expect(orderByMock).toHaveBeenCalledTimes(2);
        expect(cacheSlots.__publicOAuthProviders).toBeUndefined();
      } finally {
        delete process.env.NEXT_PHASE;
        warnSpy.mockRestore();
      }
    });

    it("非构建期 DB 异常向上抛出（不静默吞错）", async () => {
      orderByMock.mockRejectedValue(new Error("db down"));

      await expect(getPublicOAuthProviders()).rejects.toThrow("db down");
    });
  });

  describe("getActiveOAuthProviders（解密与缓存）", () => {
    it("60s 内二次调用命中缓存，不再重复查询与解密", async () => {
      orderByMock.mockResolvedValue([makeRow({ clientSecret: null })]);

      const first = await getActiveOAuthProviders();
      const second = await getActiveOAuthProviders();

      expect(first).toEqual(second);
      expect(orderByMock).toHaveBeenCalledTimes(1);
      expect(first[0]).toMatchObject({ providerId: "google" });
    });

    it("超过 60s 缓存失效后重新查询", async () => {
      orderByMock.mockResolvedValue([makeRow({ clientSecret: null })]);
      await getActiveOAuthProviders();

      setSystemTime(new Date(NOW.getTime() + CACHE_TTL_MS + 1_000));
      await getActiveOAuthProviders();

      expect(orderByMock).toHaveBeenCalledTimes(2);
    });

    it("clientSecret 为空（PKCE/public client）时以空串返回", async () => {
      orderByMock.mockResolvedValue([makeRow({ clientSecret: null })]);

      const result = await getActiveOAuthProviders();

      expect(result[0]?.clientSecret).toBe("");
    });

    it("密文格式非法时抛错（不静默降级为空 secret）", async () => {
      orderByMock.mockResolvedValue([makeRow({ clientSecret: "not-an-iv-ct-pair" })]);

      await expect(getActiveOAuthProviders()).rejects.toThrow("Invalid encrypted format");
    });
  });

  describe("写入未命中行（并发/已删除兜底）", () => {
    it("createOAuthProvider 未返回行时抛错", async () => {
      returningMock.mockResolvedValue([]);

      await expect(createOAuthProvider({ ...validInput })).rejects.toThrow("Failed to create OAuth provider");
    });

    it("updateOAuthProvider 未命中 id 时抛错", async () => {
      updateReturningMock.mockResolvedValue([]);

      await expect(updateOAuthProvider("ghost", { name: "幽灵" })).rejects.toThrow("OAuth provider not found");
    });
  });
});
