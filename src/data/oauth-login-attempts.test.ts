/**
 * OAuth 登录尝试记录 DAL 测试（v2.2.5 契约 §3.2，C18 注册开关配套）。
 *
 * 用户故事：作为通过第三方登录的用户，系统需要在登录回调插入一条「本次尝试」记录，
 * 并在会话创建时原子消费它（拒绝也消费），以免重复判定或跨请求覆盖角色快照。
 *
 * 验收标准：
 * - insertOAuthLoginAttempt：生成 21 位 ID 并在 values 中写入 provider/account/原始角色数组/创建时间
 * - findPendingAttempt：只取 (provider, account) 未消费且创建时间在 10 分钟窗口内的最近一条
 * - consumeOAuthLoginAttempt：原子消费（仅未消费记录可置位）；并发下未命中返回 false
 * - purgeExpiredAttempts：只清理「超过 10 分钟且未消费」的记录，返回清理条数
 * - 安全：全程不连真实数据库，角色数组以 jsonb 原样无损保存
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接；固定系统时间以钉死 TTL 边界断言
 */
import { describe, it, expect, mock, beforeEach, afterAll, setSystemTime } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { oauthLoginAttempts } from "@/db/schema/oauth-login-attempts";

// ── db mock ───────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock },
}));

/** nanoid 替身（钉死 21 位 ID，避免真实随机） */
const nanoidMock = mock((size?: number) => "x".repeat(size ?? 21));
mock.module("nanoid", () => ({ nanoid: nanoidMock }));

// select 链：select().from().where().orderBy().limit()
const selectFromMock = mock();
const selectWhereMock = mock();
const orderByMock = mock();
const limitMock = mock();
selectMock.mockReturnValue({ from: selectFromMock });
selectFromMock.mockReturnValue({ where: selectWhereMock });
selectWhereMock.mockReturnValue({ orderBy: orderByMock });
orderByMock.mockReturnValue({ limit: limitMock });

// insert 链：insert().values()
const valuesMock = mock();
insertMock.mockReturnValue({ values: valuesMock });

// update 链：update().set().where().returning()
const setMock = mock();
const updateWhereMock = mock();
const updateReturningMock = mock();
updateMock.mockReturnValue({ set: setMock });
setMock.mockReturnValue({ where: updateWhereMock });
updateWhereMock.mockReturnValue({ returning: updateReturningMock });

// delete 链：delete().where().returning()
const deleteWhereMock = mock();
const deleteReturningMock = mock();
deleteMock.mockReturnValue({ where: deleteWhereMock });
deleteWhereMock.mockReturnValue({ returning: deleteReturningMock });

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const { insertOAuthLoginAttempt, findPendingAttempt, consumeOAuthLoginAttempt, purgeExpiredAttempts } =
  await import("./oauth-login-attempts");

/** 固定系统时间：TTL（10 分钟）边界断言的基准 */
const NOW = new Date("2026-09-14T00:00:00.000Z");
/** 与源码 ATTEMPT_TTL_MS 同口径的窗口（10 分钟） */
const TTL_MS = 10 * 60 * 1000;
const CUTOFF = new Date(NOW.getTime() - TTL_MS);

/** 一条待消费尝试行 */
const pendingRow = {
  id: "attempt-1",
  providerId: "casdoor",
  accountId: "sub-1",
  roles: ["normal-user", "paid-user"],
};

afterAll(() => {
  setSystemTime();
});

beforeEach(() => {
  selectMock.mockClear();
  insertMock.mockClear();
  updateMock.mockClear();
  deleteMock.mockClear();
  selectFromMock.mockClear();
  selectWhereMock.mockClear();
  orderByMock.mockClear();
  limitMock.mockClear();
  valuesMock.mockClear();
  setMock.mockClear();
  updateWhereMock.mockClear();
  updateReturningMock.mockClear();
  deleteWhereMock.mockClear();
  deleteReturningMock.mockClear();
  nanoidMock.mockClear();

  valuesMock.mockResolvedValue(undefined);
  limitMock.mockResolvedValue([]);
  updateReturningMock.mockResolvedValue([]);
  deleteReturningMock.mockResolvedValue([]);
  setSystemTime(NOW);
});

describe("insertOAuthLoginAttempt（mapProfileToUser 回调写入）", () => {
  it("生成 21 位 ID 并原样写入源/账号/角色数组", async () => {
    await insertOAuthLoginAttempt({
      providerId: "casdoor",
      accountId: "sub-1",
      roles: ["normal-user", "paid-user"],
    });

    expect(nanoidMock).toHaveBeenCalledWith(21);
    expect(insertMock).toHaveBeenCalledWith(oauthLoginAttempts);
    const stored = valuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(stored.id).toBe("x".repeat(21));
    // 多角色无损（jsonb 数组，不拼接为字符串）
    expect(stored.roles).toEqual(["normal-user", "paid-user"]);
    expect(stored.providerId).toBe("casdoor");
    expect(stored.accountId).toBe("sub-1");
    expect(stored.createdAt).toBeInstanceOf(Date);
  });

  it("空角色数组也写入（无角色源登录仍需消费记录）", async () => {
    await insertOAuthLoginAttempt({ providerId: "github", accountId: "gh-1", roles: [] });

    const stored = valuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(stored.roles).toEqual([]);
  });
});

describe("findPendingAttempt（10 分钟新鲜度窗口）", () => {
  it("命中窗口内最近一条未消费记录", async () => {
    limitMock.mockResolvedValue([pendingRow]);

    const result = await findPendingAttempt("casdoor", "sub-1");

    expect(result).toEqual(pendingRow);
    expect(limitMock).toHaveBeenCalledWith(1);
  });

  it("按 (provider, account) + 未消费 + 10 分钟窗口过滤，并按创建时间倒序取最近一条", async () => {
    await findPendingAttempt("casdoor", "sub-1");

    const inspection = inspectSql(selectWhereMock.mock.calls[0]?.[0]);
    expect(inspection.params).toContain("casdoor");
    expect(inspection.params).toContain("sub-1");
    // 窗口下界 = 当前时间 - 10 分钟（阈值不可放宽）
    expect(inspection.params).toContain(CUTOFF.toISOString());
    expect(inspection.columns).toContain(oauthLoginAttempts.consumedAt);
    expect(inspection.text).toContain("is null");
    const orderInspection = inspectSql(orderByMock.mock.calls[0]?.[0]);
    expect(orderInspection.columns).toContain(oauthLoginAttempts.createdAt);
    expect(orderInspection.text).toContain("desc");
    expect(limitMock).toHaveBeenCalledWith(1);
  });

  it("窗口内无未消费记录时返回 null", async () => {
    const result = await findPendingAttempt("casdoor", "other-sub");

    expect(result).toBeNull();
  });
});

describe("consumeOAuthLoginAttempt（原子消费）", () => {
  it("未消费记录置位成功返回 true", async () => {
    updateReturningMock.mockResolvedValue([{ id: "attempt-1" }]);

    const consumed = await consumeOAuthLoginAttempt("attempt-1");

    expect(consumed).toBe(true);
    const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(setArg.consumedAt).toBeInstanceOf(Date);
    const inspection = inspectSql(updateWhereMock.mock.calls[0]?.[0]);
    expect(inspection.params).toContain("attempt-1");
    expect(inspection.columns).toContain(oauthLoginAttempts.consumedAt);
    expect(inspection.text).toContain("is null");
  });

  it("已被并发消费/记录不存在返回 false（防重复判定）", async () => {
    updateReturningMock.mockResolvedValue([]);

    const consumed = await consumeOAuthLoginAttempt("attempt-1");

    expect(consumed).toBe(false);
  });
});

describe("purgeExpiredAttempts（定时清理）", () => {
  it("清理未消费超 10 分钟与已消费超 7 天的记录并返回条数（A-86）", async () => {
    deleteReturningMock.mockResolvedValue([{ id: "a1" }, { id: "a2" }]);

    const purged = await purgeExpiredAttempts();

    expect(purged).toBe(2);
    const inspection = inspectSql(deleteWhereMock.mock.calls[0]?.[0]);
    // 边界精确为「当前时间 - 10 分钟」：既不放宽（误删新鲜记录）也不收紧（漏删）
    expect(inspection.dates[0]?.getTime()).toBe(CUTOFF.getTime());
    expect(NOW.getTime() - (inspection.dates[0]?.getTime() ?? 0)).toBe(TTL_MS);
    expect(inspection.columns).toContain(oauthLoginAttempts.createdAt);
    expect(inspection.columns).toContain(oauthLoginAttempts.consumedAt);
    expect(inspection.text).toContain("is null");
  });

  it("无过期记录时返回 0", async () => {
    const purged = await purgeExpiredAttempts();

    expect(purged).toBe(0);
  });
});

/** drizzle SQL 结构检查结果 */
interface SqlInspection {
  /** 绑定参数（字符串/布尔/数字） */
  params: unknown[];
  /** 绑定参数（Date） */
  dates: Date[];
  /** SQL 引用的列对象（与源码同引用） */
  columns: unknown[];
  /** 字符串片段拼接（操作符/关键字） */
  text: string;
}

/** 解析 drizzle SQL 对象，取出参数/日期/列引用/文本片段 */
function inspectSql(value: unknown): SqlInspection {
  const out: SqlInspection = { params: [], dates: [], columns: [], text: "" };
  const seen = new Set<object>();
  const walk = (node: unknown): void => {
    if (node === null || node === undefined) return;
    if (typeof node === "string" || typeof node === "boolean" || typeof node === "number") {
      out.params.push(node);
      return;
    }
    if (node instanceof Date) {
      out.dates.push(node);
      return;
    }
    if (typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    const obj = node as { queryChunks?: unknown; value?: unknown; name?: unknown; table?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (Array.isArray(obj.value) && obj.value.every((item) => typeof item === "string")) {
      out.text += (obj.value as string[]).join("");
      return;
    }
    if (typeof obj.name === "string" && obj.table !== undefined) {
      out.columns.push(node);
      return;
    }
    if (obj.value instanceof Date) {
      out.dates.push(obj.value);
      return;
    }
    if (obj.value !== undefined && ["string", "boolean", "number"].includes(typeof obj.value)) {
      out.params.push(obj.value);
    }
  };
  walk(value);
  return out;
}
