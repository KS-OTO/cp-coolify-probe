/**
 * 用户自助资料数据访问层测试（契约 §7.2.7 profile.*）
 *
 * - getProfile：按 userId 过滤返回 DTO；不存在返回 null
 * - listProfileSessions：按创建时间倒序、limit 50、标记 isCurrent
 * - revokeProfileSession：归属校验（越权/不存在返回 false）
 * - listUserSessionsForAdmin：管理员视角（isCurrent 全 false）
 * - forceLogoutUser：按 userId 删除并返回条数
 * - getUserDashboardOverview：登录次数/活跃会话/未读通知按 userId 统计
 * - listRecentLoginLogs：按 userId 取最近活动（limit 可配）
 *
 * @remarks
 * updateProfile 已于 S8 移除（profile.update 统一走 better-auth updateUser，
 * 校验与审计下沉 databaseHooks，直写 DAL 的双通道旁路被关闭）。
 * 通过 mock.module("@/db") 隔离数据库，仅断言外部行为（参数传递、返回结构）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

import { sessions, users } from "@/db/schema/users";

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const updateMock = mock();
const deleteMock = mock();
const insertMock = mock();
const countMock = mock();

mock.module("@/db", () => ({
  db: { select: selectMock, update: updateMock, delete: deleteMock, insert: insertMock, $count: countMock },
}));

// insert 链：insert(table).values({...})
const insertValuesMock = mock(async () => undefined);
insertMock.mockReturnValue({ values: insertValuesMock });

// update 链：update().set().where().returning()（revokeProfileSession 等使用）
const setMock = mock();
const updateWhereMock = mock();
const updateReturningMock = mock(async () => []);
updateMock.mockReturnValue({ set: setMock });
setMock.mockReturnValue({ where: updateWhereMock });
updateWhereMock.mockReturnValue({ returning: updateReturningMock });

// delete 链：delete().where().returning()
const deleteWhereMock = mock();
const deleteReturningMock = mock(async () => []);
deleteMock.mockReturnValue({ where: deleteWhereMock });
deleteWhereMock.mockReturnValue({ returning: deleteReturningMock });

/** 构造 select 链：select().from().where().orderBy().limit() */
function makeChain(terminal: "limit" | "orderBy") {
  const from = mock();
  const where = mock();
  const orderBy = mock();
  const limit = mock();
  from.mockReturnValue({ where });
  where.mockReturnValue({ orderBy, limit });
  orderBy.mockReturnValue({ limit });
  if (terminal === "orderBy") orderBy.mockResolvedValue([]);
  else limit.mockResolvedValue([]);
  return { from, where, orderBy, limit };
}

/** 从 drizzle SQL 对象提取绑定参数（用于断言筛选条件） */
function extractSqlParams(value: unknown): unknown[] {
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (node === null) return;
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
    if (obj.value !== undefined && ["string", "boolean", "number"].includes(typeof obj.value)) {
      params.push(obj.value);
    }
  };
  walk(value);
  return params;
}

/** 从 drizzle SQL 对象中深度收集 Date 绑定值（时间边界断言用，防循环引用） */
function collectDates(value: unknown): Date[] {
  const out: Date[] = [];
  const seen = new Set<object>();
  const walk = (node: unknown): void => {
    if (node === null || node === undefined) return;
    if (node instanceof Date) {
      out.push(node);
      return;
    }
    if (typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    for (const key of Object.keys(node as Record<string, unknown>)) {
      walk((node as Record<string, unknown>)[key]);
    }
  };
  walk(value);
  return out;
}

const {
  forceLogoutUser,
  getProfile,
  listProfileSessions,
  listUserSessionsForAdmin,
  revokeProfileSession,
  getUserDashboardOverview,
  listRecentLoginLogs,
} = await import("./profile");

const sampleUserRow = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  emailVerified: true,
  image: null,
  bio: "Hello",
  timezone: "Asia/Shanghai",
  locale: "zh-CN",
  role: "user",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

beforeEach(() => {
  selectMock.mockClear();
  updateMock.mockClear();
  deleteMock.mockClear();
  insertMock.mockClear();
  insertValuesMock.mockClear();
  countMock.mockClear();
  setMock.mockClear();
  updateWhereMock.mockClear();
  deleteWhereMock.mockClear();
  updateMock.mockReturnValue({ set: setMock });
  setMock.mockReturnValue({ where: updateWhereMock });
  updateWhereMock.mockReturnValue({ returning: updateReturningMock });
  updateReturningMock.mockResolvedValue([]);
  deleteMock.mockReturnValue({ where: deleteWhereMock });
  deleteWhereMock.mockReturnValue({ returning: deleteReturningMock });
  deleteReturningMock.mockResolvedValue([]);
  insertMock.mockReturnValue({ values: insertValuesMock });
  countMock.mockResolvedValue(0);
});

describe("getProfile", () => {
  it("按 userId 过滤并返回完整 DTO", async () => {
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue([sampleUserRow]);
    selectMock.mockReturnValue(chain);

    const result = await getProfile("u1");

    expect(chain.from).toHaveBeenCalledWith(users);
    expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["u1"]);
    expect(result).toEqual(sampleUserRow);
  });

  it("role 为空时收敛为 user", async () => {
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue([{ ...sampleUserRow, role: null }]);
    selectMock.mockReturnValue(chain);

    const result = await getProfile("u1");
    expect(result?.role).toBe("user");
  });

  it("用户不存在返回 null", async () => {
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue([]);
    selectMock.mockReturnValue(chain);
    expect(await getProfile("nobody")).toBeNull();
  });
});

describe("listProfileSessions", () => {
  const sessionRows = [
    {
      id: "s1",
      userId: "u1",
      ipAddress: "127.0.0.1",
      userAgent: "bun-test",
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
      expiresAt: new Date("2026-02-02T00:00:00.000Z"),
    },
    {
      id: "s2",
      userId: "u1",
      ipAddress: "10.0.0.1",
      userAgent: "curl",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      expiresAt: new Date("2026-02-01T00:00:00.000Z"),
    },
  ];

  it("按 userId 过滤、倒序、limit 50，并标记 isCurrent", async () => {
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue(sessionRows);
    selectMock.mockReturnValue(chain);

    const result = await listProfileSessions("u1", "s2");

    expect(chain.from).toHaveBeenCalledWith(sessions);
    expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["u1"]);
    expect(chain.limit).toHaveBeenCalledWith(50);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ id: "s1", isCurrent: false });
    expect(result[1]).toMatchObject({ id: "s2", isCurrent: true });
  });
});

describe("revokeProfileSession", () => {
  it("归属匹配时返回 true；WHERE 同时含 sessionId 与 userId（P1-1 修复：先验后删）", async () => {
    deleteReturningMock.mockResolvedValue([{ id: "s1", userId: "u1" }]);
    expect(await revokeProfileSession("s1", "u1")).toBe(true);
    // 归属并入删除条件：and(sessions.id, sessions.userId) → 参数 [s1, u1]
    expect(extractSqlParams(deleteWhereMock.mock.calls[0]?.[0])).toEqual(["s1", "u1"]);
  });

  it("越权/不存在（删除无行命中）返回 false", async () => {
    deleteReturningMock.mockResolvedValue([]);
    expect(await revokeProfileSession("s1", "u1")).toBe(false);
    expect(await revokeProfileSession("gone", "u1")).toBe(false);
  });
});

describe("listUserSessionsForAdmin", () => {
  it("管理员视角仅未过期会话且 isCurrent 全 false（#138 过期过滤）", async () => {
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue([
      { id: "s1", userId: "u9", ipAddress: null, userAgent: null, createdAt: new Date(), expiresAt: new Date() },
    ]);
    selectMock.mockReturnValue(chain);

    const result = await listUserSessionsForAdmin("u9");
    expect(chain.limit).toHaveBeenCalledWith(50);
    expect(result).toHaveLength(1);
    expect(result[0].isCurrent).toBe(false);
    // where 条件：userId 绑定（extractSqlParams 仅收原生值——Date 谓词不可见，
    // 过滤语义由源码 gt(sessions.expiresAt, now) 保证）
    const params = extractSqlParams(chain.where.mock.calls[0]?.[0]);
    expect(params).toContain("u9");
  });
});

describe("forceLogoutUser", () => {
  it("按 userId 删除并返回条数", async () => {
    deleteReturningMock.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
    expect(await forceLogoutUser("u1")).toBe(2);
    expect(extractSqlParams(deleteWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
  });

  it("无会话时返回 0", async () => {
    deleteReturningMock.mockResolvedValue([]);
    expect(await forceLogoutUser("u1")).toBe(0);
  });
});

describe("getUserDashboardOverview", () => {
  it("按 userId 统计登录次数/活跃会话/未读通知并取最近登录时间", async () => {
    const lastLoginAt = new Date("2026-05-01T08:00:00.000Z");
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue([{ createdAt: lastLoginAt }]);
    selectMock.mockReturnValue(chain);
    countMock.mockResolvedValueOnce(7).mockResolvedValueOnce(2).mockResolvedValueOnce(4);

    const result = await getUserDashboardOverview("u1");

    expect(result).toEqual({
      loginCount: 7,
      activeSessions: 2,
      unreadNotifications: 4,
      lastLoginAt,
    });
    // 三个计数均以当前用户为作用域：登录成功 / 未过期会话 / 未读通知
    expect(countMock).toHaveBeenCalledTimes(3);
    expect(extractSqlParams(countMock.mock.calls[0]?.[1])).toEqual(["u1", "success"]);
    expect(extractSqlParams(countMock.mock.calls[2]?.[1])).toEqual(["u1", false]);
    // 活跃会话以「过期时间 > 当前时间」为界
    const sessionBoundary = collectDates(countMock.mock.calls[1]?.[1]);
    expect(sessionBoundary).toHaveLength(1);
    expect(Math.abs((sessionBoundary[0] as Date).getTime() - Date.now())).toBeLessThan(5_000);
    expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["u1", "success"]);
    expect(chain.limit).toHaveBeenCalledWith(1);
  });

  it("无登录记录时 lastLoginAt 为 null", async () => {
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue([]);
    selectMock.mockReturnValue(chain);

    const result = await getUserDashboardOverview("u1");

    expect(result.lastLoginAt).toBeNull();
  });
});

describe("listRecentLoginLogs", () => {
  it("默认取最近 5 条并按 userId 过滤", async () => {
    const rows = [
      { id: "log-1", createdAt: new Date("2026-05-02T00:00:00.000Z"), result: "success", failReason: null },
      { id: "log-2", createdAt: new Date("2026-05-01T00:00:00.000Z"), result: "failure", failReason: "WRONG_PASSWORD" },
    ];
    const chain = makeChain("limit");
    chain.limit.mockResolvedValue(rows);
    selectMock.mockReturnValue(chain);

    expect(await listRecentLoginLogs("u1")).toEqual(rows);
    expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["u1"]);
    expect(chain.limit).toHaveBeenCalledWith(5);
  });

  it("按传入 limit 截断", async () => {
    const chain = makeChain("limit");
    selectMock.mockReturnValue(chain);

    await listRecentLoginLogs("u1", 20);

    expect(chain.limit).toHaveBeenCalledWith(20);
  });
});
