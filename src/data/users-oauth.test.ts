/**
 * OAuth 用户绑定查询 DAL 测试（v2.2 契约 §3.1 / v2.2.5 §3.2）。
 *
 * 用户故事：作为通过第三方登录的用户，系统需要在登录回调中定位我的本地账号
 * （已绑定判定、唯一字段冲突检查），并把本次登录的角色快照写回我的用户记录。
 *
 * 验收标准：
 * - findBoundAccounts：按 userId 联表返回该用户全部第三方绑定（provider/account/banned）
 * - findBoundUser：按 (providerId, accountId) 命中原用户；未命中返回 null
 * - findUserByUniqueField：field=id 查 accounts 且带 provider 维度（OCR-H6：
 *   跨源同 sub 不得误判为冲突目标）；email/phone 查 users；未命中返回 null
 * - updateOAuthLoginSnapshot：写回 role/externalRole；externalRole 为 null 时来源源
 *   一并置空（C9，不残留上次登录源）
 * - 安全：查询投影不返回、写回不写入任何凭证类敏感列
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为（查询目标/参数、返回结构）
 */
import { describe, it, expect, mock, beforeEach, type Mock } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { accounts, users } from "@/db/schema/users";

// ── db mock ───────────────────────────────────────

const selectMock = mock();
const updateMock = mock();

mock.module("@/db", () => ({
  db: { select: selectMock, update: updateMock, insert: mock(), delete: mock() },
}));

// update 链：update().set().where()
const setMock = mock();
const updateWhereMock = mock(async () => undefined);
updateMock.mockReturnValue({ set: setMock });
setMock.mockReturnValue({ where: updateWhereMock });

/**
 * select 链替身节点集合
 *
 * - fromMock：查询目标表
 * - whereMock：where 条件
 * - innerJoinMock：users × accounts 联表
 * - limitMock：limit 终端
 */
interface SelectChain {
  fromMock: Mock<(...args: unknown[]) => unknown>;
  whereMock: Mock<(...args: unknown[]) => unknown>;
  innerJoinMock: Mock<(...args: unknown[]) => unknown>;
  limitMock: Mock<(...args: unknown[]) => unknown>;
}

/**
 * 构造 select 链：select(projection).from(table)[.innerJoin(table2, cond)].where(cond)[.limit(n)]
 *
 * where 末端既可被直接 await（findBoundAccounts），也可继续 .limit()（其余查询）。
 *
 * @param rows - 该查询 resolve 的行数组
 */
function makeSelectChain(rows: unknown[]): SelectChain {
  const limitMock = mock(async () => rows);
  const whereMock = mock();
  const innerJoinMock = mock();
  const fromMock = mock();
  whereMock.mockReturnValue(Object.assign(Promise.resolve(rows), { limit: limitMock }));
  innerJoinMock.mockReturnValue({ where: whereMock });
  fromMock.mockReturnValue({ where: whereMock, innerJoin: innerJoinMock });
  selectMock.mockReturnValue({ from: fromMock });
  return { fromMock, whereMock, innerJoinMock, limitMock };
}

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const { findBoundAccounts, findBoundUser, findUserByUniqueField, updateOAuthLoginSnapshot } =
  await import("./users-oauth");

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

/** 断言查询投影恰好只含安全列（凭证类列一律不返回） */
function expectProjectionKeys(projection: unknown, expected: string[]): void {
  expect(Object.keys(projection as Record<string, unknown>).toSorted()).toEqual(expected);
}

let chain: SelectChain;

beforeEach(() => {
  selectMock.mockClear();
  updateMock.mockClear();
  setMock.mockClear();
  updateWhereMock.mockClear();
  chain = makeSelectChain([]);
});

describe("findBoundAccounts（已绑定用户判定）", () => {
  it("按 userId 联表返回该用户全部第三方绑定", async () => {
    const rows = [
      { providerId: "casdoor", accountId: "sub-1", banned: false },
      { providerId: "github", accountId: "gh-9", banned: true },
    ];
    chain = makeSelectChain(rows);

    const result = await findBoundAccounts("u1");

    expect(result).toEqual(rows);
    expect(chain.innerJoinMock).toHaveBeenCalled();
    expect(extractSqlParams(chain.whereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
  });

  it("无绑定时返回空数组", async () => {
    const result = await findBoundAccounts("u-none");

    expect(result).toEqual([]);
  });

  it("投影只含 provider/account/banned（不返回凭证类列）", async () => {
    await findBoundAccounts("u1");

    expectProjectionKeys(selectMock.mock.calls[0]?.[0], ["accountId", "banned", "providerId"]);
  });
});

describe("findBoundUser（已绑定用户定位）", () => {
  it("按 (providerId, accountId) 命中已绑定用户", async () => {
    chain = makeSelectChain([{ id: "u1", banned: false }]);

    const result = await findBoundUser("casdoor", "sub-1");

    expect(result).toEqual({ id: "u1", banned: false });
    expect(chain.limitMock).toHaveBeenCalledWith(1);
    expect(extractSqlParams(chain.whereMock.mock.calls[0]?.[0])).toEqual(["casdoor", "sub-1"]);
  });

  it("已绑定用户被禁用时回传 banned=true（供调用方拒绝登录）", async () => {
    chain = makeSelectChain([{ id: "u9", banned: true }]);

    const result = await findBoundUser("casdoor", "sub-9");

    expect(result).toEqual({ id: "u9", banned: true });
  });

  it("未绑定时返回 null", async () => {
    const result = await findBoundUser("casdoor", "ghost");

    expect(result).toBeNull();
  });

  it("投影只含 id/banned（不返回凭证类列）", async () => {
    await findBoundUser("casdoor", "sub-1");

    expectProjectionKeys(selectMock.mock.calls[0]?.[0], ["banned", "id"]);
  });
});

describe("findUserByUniqueField（唯一字段冲突检查）", () => {
  it("field=id 时按 (provider, account) 查，跨源同 sub 不误判（OCR-H6）", async () => {
    chain = makeSelectChain([{ id: "u1", banned: false }]);

    const result = await findUserByUniqueField("id", "sub-1", "casdoor");

    expect(result).toEqual({ id: "u1", banned: false });
    expect(chain.fromMock.mock.calls[0]?.[0]).toBe(accounts);
    expect(extractSqlParams(chain.whereMock.mock.calls[0]?.[0])).toEqual(["casdoor", "sub-1"]);
  });

  it("field=id 缺 providerId 时仅按 accountId 查（调用方缺参兜底路径）", async () => {
    chain = makeSelectChain([]);

    const result = await findUserByUniqueField("id", "sub-1");

    expect(result).toBeNull();
    expect(extractSqlParams(chain.whereMock.mock.calls[0]?.[0])).toEqual(["sub-1"]);
  });

  it("field=email 时按 users.email 精确查询", async () => {
    chain = makeSelectChain([{ id: "u2", banned: false }]);

    const result = await findUserByUniqueField("email", "alice@example.com");

    expect(result).toEqual({ id: "u2", banned: false });
    expect(chain.fromMock.mock.calls[0]?.[0]).toBe(users);
    expect(chain.innerJoinMock).not.toHaveBeenCalled();
    expect(extractSqlParams(chain.whereMock.mock.calls[0]?.[0])).toEqual(["alice@example.com"]);
  });

  it("唯一字段未命中时返回 null（首登无冲突）", async () => {
    const result = await findUserByUniqueField("email", "new@example.com");

    expect(result).toBeNull();
  });
});

describe("updateOAuthLoginSnapshot（C9 登录快照写回）", () => {
  it("有外部角色时写回 role/externalRole 并记录来源源", async () => {
    await updateOAuthLoginSnapshot("u1", "paid-user", "casdoor-paid", "casdoor");

    const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(setArg).toMatchObject({
      role: "paid-user",
      externalRole: "casdoor-paid",
      externalRoleProvider: "casdoor",
    });
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
  });

  it("无外部角色时来源源一并置空（不残留上次登录源）", async () => {
    await updateOAuthLoginSnapshot("u1", "normal-user", null, "casdoor");

    const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(setArg).toMatchObject({ role: "normal-user", externalRole: null });
    expect(setArg.externalRoleProvider).toBeNull();
  });

  it("仅写回角色快照四字段（不触碰凭证类列）", async () => {
    await updateOAuthLoginSnapshot("u1", "normal-user", null, null);

    const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(setArg).toSorted()).toEqual(["externalRole", "externalRoleProvider", "role", "updatedAt"]);
  });
});
