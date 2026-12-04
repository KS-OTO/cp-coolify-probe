/**
 * 用户数据访问层测试
 *
 * - listUsers：分页参数正确映射 limit/offset，search/role/banned/loginMethod/phoneBound/phoneVerified 触发对应筛选
 * - getUserById：返回含 oauthAccounts / recentSessions 的详情结构，不存在时返回 null
 * - updateUserName：写入新值与 updatedAt，按 userId 定位（角色写路径见 users-admin.test.ts 守卫版）
 * - countActiveAdmins：仅统计未禁用 admin（LAST_ADMIN 保护口径）
 * - hasCredentialAccount：删除 fail-closed 判定
 * - getUserEmailRoleStatus / getUserAuthStatus：角色禁用即时失效（缺行默认启用）
 * - softDeleteUser / revokeUserCredentials：DELETED 终态匿名化 + 凭证销毁（按 userId 限定）
 * - getUserDashboardStats：总数/活跃同口径排除软删用户，并联取角色与组织数
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为（参数传递、返回结构）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { apikey } from "@/db/schema/api-key";
import { apiKeys } from "@/db/schema/api-keys";
import { organizationTable } from "@/db/schema/organization-plugin";
import { roles as rolesTable } from "@/db/schema/roles";
import { users, accounts, sessions } from "@/db/schema/users";

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const updateMock = mock();
const countMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    insert: mock(),
    update: updateMock,
    delete: deleteMock,
    $count: countMock,
  },
}));

// update 链：update().set().where().returning()
const setMock = mock();
const updateWhereMock = mock();
const updateReturningMock = mock(async () => []);
updateMock.mockReturnValue({ set: setMock });
setMock.mockReturnValue({ where: updateWhereMock });
updateWhereMock.mockReturnValue({ returning: updateReturningMock });

// delete 链：delete().where()（凭证销毁中的会话删除）
const deleteWhereMock = mock(async () => undefined);
deleteMock.mockReturnValue({ where: deleteWhereMock });

/**
 * 构造一条完整的 select 链：select().from().where().orderBy().limit().offset()
 *
 * leftJoin 供 users×roles 关联查询（getUserEmailRoleStatus / getUserAuthStatus）使用。
 *
 * @param terminal - 该查询最终调用的链节点（其返回 Promise<rows>）
 */
let countRows: unknown[] = [];

function makeChain(terminal: "offset" | "orderBy" | "limit" | "where") {
  const from = mock();
  const where = mock();
  const orderBy = mock();
  const limit = mock();
  const offset = mock();
  const leftJoin = mock();
  from.mockReturnValue({ where, leftJoin });
  leftJoin.mockReturnValue({ where });
  where.mockReturnValue({
    orderBy,
    limit,
    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then: (resolve: (value: unknown[]) => unknown) => resolve(countRows),
  });
  orderBy.mockReturnValue({ limit });
  limit.mockReturnValue({ offset });
  if (terminal === "offset") offset.mockResolvedValue([]);
  else if (terminal === "orderBy") orderBy.mockResolvedValue([]);
  else if (terminal === "where") where.mockResolvedValue([]);
  else limit.mockResolvedValue([]);
  return { from, where, orderBy, limit, offset, leftJoin };
}

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const {
  listUsers,
  getUserById,
  updateUserName,
  countActiveAdmins,
  hasCredentialAccount,
  getUserEmailRoleStatus,
  getUserAuthStatus,
  softDeleteUser,
  revokeOAuthTokensForUser,
  revokeUserCredentials,
  getUserDashboardStats,
} = await import("./users");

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

/** 从 drizzle SQL 对象深度收集字符串值（防循环引用，不能用 JSON.stringify） */
function collectStrings(value: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<object>();
  const walk = (node: unknown): void => {
    if (node === null || node === undefined) return;
    if (typeof node === "string") {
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

/** 列表查询入参的通用默认值 */
const baseListParams = {
  page: 1,
  pageSize: 10,
  search: undefined,
  role: undefined,
  banned: undefined,
  loginMethod: undefined,
  sortBy: undefined,
  sortDirection: undefined,
};

beforeEach(() => {
  selectMock.mockClear();
  updateMock.mockClear();
  countMock.mockClear();
  countRows = [];
  deleteMock.mockClear();
  setMock.mockClear();
  updateWhereMock.mockClear();
  deleteWhereMock.mockClear();
  // 恢复默认实现
  updateMock.mockReturnValue({ set: setMock });
  setMock.mockReturnValue({ where: updateWhereMock });
  updateWhereMock.mockReturnValue({ returning: updateReturningMock });
  updateReturningMock.mockResolvedValue([]);
  deleteMock.mockReturnValue({ where: deleteWhereMock });
  countMock.mockResolvedValue(0);
  // 默认 select 链（limit 返回 []）：softDeleteUser 的存在性预查等依赖
  selectMock.mockReturnValue(makeChain("limit"));
});

describe("用户数据访问层 (src/data/users.ts)", () => {
  describe("listUsers", () => {
    it("将 page/pageSize 映射为 limit/offset 并返回 items 与 total", async () => {
      const chain = makeChain("offset");
      const items = [{ id: "u1", name: "张三" }];
      chain.offset.mockResolvedValue(items);
      countRows = [{ value: 5 }];
      selectMock.mockReturnValue(chain);

      const result = await listUsers({
        ...baseListParams,
        page: 2,
        pageSize: 20,
      });

      expect(chain.from).toHaveBeenCalledWith(users);
      expect(chain.limit).toHaveBeenCalledWith(20);
      expect(chain.offset).toHaveBeenCalledWith(20); // (2-1) * 20
      // 默认排除 DELETED 终态（匿名化 email 模式）
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["deleted-%@deleted.local"]);
      // 计数查询复用同一筛选条件（同一 SQL 引用）
      expect(chain.where).toHaveBeenCalledTimes(2);
      expect(chain.where.mock.calls[1]?.[0]).toBe(chain.where.mock.calls[0]?.[0]);
      expect(result).toEqual({ items, total: 5 });
    });

    it("传入 search 时生成 ilike 模糊匹配条件（name 与 email）", async () => {
      const chain = makeChain("offset");
      const items = [{ id: "u1", name: "Alice" }];
      chain.offset.mockResolvedValue(items);
      countRows = [{ value: 1 }];
      selectMock.mockReturnValue(chain);

      const result = await listUsers({ ...baseListParams, search: "alice" });

      const whereArg = chain.where.mock.calls[0]?.[0];
      expect(whereArg).toBeDefined();
      // deleted 过滤 + name/email ilike
      expect(extractSqlParams(whereArg)).toEqual(["deleted-%@deleted.local", "%alice%", "%alice%", "%alice%"]);
      expect(result.items).toEqual(items);
      expect(chain.where).toHaveBeenCalledTimes(2);
      expect(chain.where.mock.calls[1]?.[0]).toBe(whereArg);
    });

    it("传入有效 role（数组）时生成角色 IN 筛选", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, role: ["admin"] });

      const whereArg = chain.where.mock.calls[0]?.[0];
      expect(whereArg).toBeDefined();
      const values = collectStrings(whereArg);
      expect(values).toContain("deleted-%@deleted.local");
      expect(values).toContain("admin");
    });

    it("传入多值 role 时生成 IN 筛选（v2.2）", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({
        ...baseListParams,
        role: ["normal-user", "paid-user"],
      });

      const whereArg = chain.where.mock.calls[0]?.[0];
      expect(whereArg).toBeDefined();
      // 深度收集字符串值（drizzle SQL 对象可能含循环引用，不能 JSON.stringify）
      const values = collectStrings(whereArg);
      expect(values).toContain("deleted-%@deleted.local");
      expect(values).toContain("normal-user");
      expect(values).toContain("paid-user");
    });

    it("role 为空数组时不生成角色筛选条件（仍排除 DELETED）", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, role: [] });

      const whereArg = chain.where.mock.calls[0]?.[0];
      expect(whereArg).toBeDefined();
      expect(extractSqlParams(whereArg)).toEqual(["deleted-%@deleted.local"]);
    });

    it("sortBy=name 且升序时按 name 列排序", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({
        ...baseListParams,
        sortBy: "name",
        sortDirection: "asc",
      });

      expect(chain.orderBy).toHaveBeenCalledTimes(1);
      const orderArg = chain.orderBy.mock.calls[0]?.[0];
      expect(orderArg).toBeDefined();
      expect(extractSqlParams(orderArg)).toEqual([]); // 排序表达式不含参数
    });

    it("sortBy=lastAuthAt 按最近认证时间排序", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, sortBy: "lastAuthAt", sortDirection: "desc" });

      expect(chain.orderBy).toHaveBeenCalledTimes(1);
      expect(chain.orderBy.mock.calls[0]?.[0]).toBeDefined();
    });

    it("banned=true 时生成禁用状态等值筛选", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, banned: true });

      const whereArg = chain.where.mock.calls[0]?.[0];
      expect(extractSqlParams(whereArg)).toEqual(["deleted-%@deleted.local", true]);
    });

    it("banned=false 时仍生成筛选（区分「未传」与「显式 false」）", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, banned: false });

      // 若实现误用真值判断（if (banned)），显式 false 会被丢弃
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["deleted-%@deleted.local", false]);
    });

    it("loginMethod 时按最近登录方式筛选", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, loginMethod: "email" });

      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["deleted-%@deleted.local", "email"]);
    });

    it("关键词为数字时同时匹配手机号（含格式化输入归一）", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, search: "+86 182 2852 3819" });

      const params = extractSqlParams(chain.where.mock.calls[0]?.[0]);
      expect(params).toContain("%+86 182 2852 3819%");
      // +86 前缀归一后参与手机号 ilike（位数 ≥ 3）
      expect(params).toContain("%18228523819%");
    });

    it("关键词不含数字时不追加手机号匹配条件", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers({ ...baseListParams, search: "alice" });

      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual([
        "deleted-%@deleted.local",
        "%alice%",
        "%alice%",
        "%alice%",
      ]);
    });

    it("phoneBound=true/false 生成手机号 IS NOT NULL / IS NULL 筛选", async () => {
      const boundChain = makeChain("offset");
      selectMock.mockReturnValue(boundChain);
      await listUsers({ ...baseListParams, phoneBound: true });
      const boundSql = collectStrings(boundChain.where.mock.calls[0]?.[0]).join(" ").toLowerCase();
      expect(boundSql).toContain("phone_number");
      expect(boundSql).toContain("is not null");

      const unboundChain = makeChain("offset");
      selectMock.mockReturnValue(unboundChain);
      await listUsers({ ...baseListParams, phoneBound: false });
      const unboundSql = collectStrings(unboundChain.where.mock.calls[0]?.[0]).join(" ").toLowerCase();
      expect(unboundSql).toContain("phone_number");
      expect(unboundSql).toContain("is null");
      expect(unboundSql).not.toContain("is not null");
    });

    it("phoneVerified=true 只看已验证；=false 限定已绑定但未验证", async () => {
      const verifiedChain = makeChain("offset");
      selectMock.mockReturnValue(verifiedChain);
      await listUsers({ ...baseListParams, phoneVerified: true });
      expect(extractSqlParams(verifiedChain.where.mock.calls[0]?.[0])).toEqual(["deleted-%@deleted.local", true]);

      const unverifiedChain = makeChain("offset");
      selectMock.mockReturnValue(unverifiedChain);
      await listUsers({ ...baseListParams, phoneVerified: false });
      const unverifiedParams = extractSqlParams(unverifiedChain.where.mock.calls[0]?.[0]);
      expect(unverifiedParams).toEqual(["deleted-%@deleted.local", false]);
      // 未验证口径必须排除未绑定用户
      expect(collectStrings(unverifiedChain.where.mock.calls[0]?.[0]).join(" ").toLowerCase()).toContain("is not null");
    });

    it("sortBy=email / 未知列时回落到对应排序列", async () => {
      const emailChain = makeChain("offset");
      selectMock.mockReturnValue(emailChain);
      await listUsers({
        ...baseListParams,
        sortBy: "email",
        sortDirection: "desc",
      });
      expect(collectStrings(emailChain.orderBy.mock.calls[0]?.[0])).toContain("email");

      const defaultChain = makeChain("offset");
      selectMock.mockReturnValue(defaultChain);
      await listUsers({
        ...baseListParams,
        sortBy: "unknown",
        sortDirection: "asc",
      });
      expect(collectStrings(defaultChain.orderBy.mock.calls[0]?.[0])).toContain("created_at");
    });

    it("仅投影 UserListItemDTO 声明的字段（不整行透出敏感列）", async () => {
      const chain = makeChain("offset");
      selectMock.mockReturnValue(chain);

      await listUsers(baseListParams);

      expect(Object.keys(selectMock.mock.calls[0]?.[0] as object)).toEqual([
        "id",
        "name",
        "email",
        "emailVerified",
        "phoneNumber",
        "phoneNumberVerified",
        "role",
        "banned",
        "image",
        "lastLoginMethod",
        "mustChangePassword",
        "createdAt",
        "lastAuthAt",
        "hasApp",
        "activeDevices",
        "totalDevices",
        "policyStatus",
        "consentGranted",
        "consentRevoked",
        "consentUnset",
      ]);
    });
  });

  describe("getUserById", () => {
    it("返回含 oauthAccounts 与 recentSessions 的用户详情", async () => {
      const userRow = {
        id: "u1",
        name: "张三",
        email: "zhang@example.com",
        emailVerified: true,
        phoneNumber: "18228523819",
        phoneNumberVerified: true,
        role: "admin",
        banned: false,
        image: null,
        lastLoginMethod: "credentials",
        mustChangePassword: true,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-02T00:00:00.000Z"),
        banReason: null,
        banExpires: null,
        bio: "平台管理员",
        timezone: "Asia/Shanghai",
        locale: "zh-CN",
        twoFactorEnabled: true,
      };
      const accountRows = [
        {
          providerId: "google",
          accountId: "acc-1",
          createdAt: new Date("2026-01-03T00:00:00.000Z"),
          updatedAt: new Date("2026-01-03T00:00:00.000Z"),
        },
      ];
      const sessionRows = [
        {
          id: "s1",
          ipAddress: "127.0.0.1",
          userAgent: "bun-test",
          createdAt: new Date("2026-01-04T00:00:00.000Z"),
          expiresAt: new Date("2026-02-04T00:00:00.000Z"),
        },
      ];

      const userChain = makeChain("limit");
      userChain.limit.mockResolvedValue([userRow]);
      const accountsChain = makeChain("orderBy");
      accountsChain.orderBy.mockResolvedValue(accountRows);
      const sessionsChain = makeChain("limit");
      sessionsChain.limit.mockResolvedValue(sessionRows);
      const chains = [userChain, accountsChain, sessionsChain];
      selectMock.mockImplementation(() => chains.shift()!);

      const result = await getUserById("u1");

      expect(selectMock).toHaveBeenCalledTimes(3);
      expect(result).not.toBeNull();
      expect(result).toMatchObject({
        id: "u1",
        name: "张三",
        role: "admin",
        phoneNumber: "18228523819",
        phoneNumberVerified: true,
        mustChangePassword: true,
        bio: "平台管理员",
        timezone: "Asia/Shanghai",
        locale: "zh-CN",
        twoFactorEnabled: true,
        oauthAccounts: accountRows,
        recentSessions: sessionRows,
      });
      expect(userChain.from).toHaveBeenCalledWith(users);
      expect(accountsChain.from).toHaveBeenCalledWith(accounts);
      expect(sessionsChain.from).toHaveBeenCalledWith(sessions);
      expect(extractSqlParams(accountsChain.where.mock.calls[0]?.[0])).toEqual(["u1"]);
      expect(extractSqlParams(sessionsChain.where.mock.calls[0]?.[0])).toEqual(["u1"]);
      expect(sessionsChain.limit).toHaveBeenCalledWith(10);
    });

    it("用户不存在时返回 null", async () => {
      const userChain = makeChain("limit");
      const accountsChain = makeChain("orderBy");
      const sessionsChain = makeChain("limit");
      const chains = [userChain, accountsChain, sessionsChain];
      selectMock.mockImplementation(() => chains.shift()!);

      const result = await getUserById("nobody");

      expect(result).toBeNull();
    });
  });

  describe("revokeOAuthTokensForUser", () => {
    it("依次删除 access token 与 refresh token（按 userId）", async () => {
      deleteMock.mockClear();
      deleteWhereMock.mockClear();

      await revokeOAuthTokensForUser("u1");

      expect(deleteMock).toHaveBeenCalledTimes(2);
      expect(deleteWhereMock).toHaveBeenCalledTimes(2);
      expect(extractSqlParams(deleteWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
      expect(extractSqlParams(deleteWhereMock.mock.calls[1]?.[0])).toEqual(["u1"]);
    });
  });

  describe("updateUserName", () => {
    it("写入 name 与 updatedAt，返回是否生效", async () => {
      updateReturningMock.mockResolvedValue([{ id: "u1" }]);

      expect(await updateUserName("u1", "新名字")).toBe(true);

      const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(setArg).toMatchObject({ name: "新名字" });
      expect(setArg?.updatedAt).toBeInstanceOf(Date);
      expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
    });

    it("目标不存在时返回 false（无行命中）", async () => {
      updateReturningMock.mockResolvedValue([]);

      expect(await updateUserName("ghost", "新名字")).toBe(false);
    });
  });

  describe("countActiveAdmins", () => {
    it("仅统计未禁用 admin（LAST_ADMIN 保护口径）", async () => {
      const chain = makeChain("where");
      chain.where.mockResolvedValue([{ count: 3 }]);
      selectMock.mockReturnValue(chain);

      expect(await countActiveAdmins()).toBe(3);
      expect(chain.from).toHaveBeenCalledWith(users);
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["admin", false]);
    });

    it("无命中行时计数为 0", async () => {
      const chain = makeChain("where");
      chain.where.mockResolvedValue([]);
      selectMock.mockReturnValue(chain);

      expect(await countActiveAdmins()).toBe(0);
    });
  });

  describe("hasCredentialAccount", () => {
    it("命中 credential 账号返回 true，按 userId + providerId 限定", async () => {
      const chain = makeChain("limit");
      chain.limit.mockResolvedValue([{ id: "acc-1" }]);
      selectMock.mockReturnValue(chain);

      expect(await hasCredentialAccount("u1")).toBe(true);
      expect(chain.from).toHaveBeenCalledWith(accounts);
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["u1", "credential"]);
    });

    it("仅有 OAuth 账号时返回 false（删除 fail-closed 判定）", async () => {
      const chain = makeChain("limit");
      selectMock.mockReturnValue(chain);

      expect(await hasCredentialAccount("u1")).toBe(false);
    });
  });

  describe("getUserEmailRoleStatus", () => {
    it("角色禁用时返回 roleEnabled=false（登录拦截）", async () => {
      const chain = makeChain("limit");
      chain.limit.mockResolvedValue([{ roleEnabled: false }]);
      selectMock.mockReturnValue(chain);

      expect(await getUserEmailRoleStatus("user@example.com")).toEqual({
        roleEnabled: false,
      });
      expect(chain.leftJoin).toHaveBeenCalledTimes(1);
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["user@example.com"]);
    });

    it("用户所属角色已删除（leftJoin 未命中）时默认启用", async () => {
      const chain = makeChain("limit");
      chain.limit.mockResolvedValue([{ roleEnabled: null }]);
      selectMock.mockReturnValue(chain);

      expect(await getUserEmailRoleStatus("user@example.com")).toEqual({
        roleEnabled: true,
      });
    });

    it("邮箱不存在返回 null", async () => {
      const chain = makeChain("limit");
      selectMock.mockReturnValue(chain);

      expect(await getUserEmailRoleStatus("ghost@example.com")).toBeNull();
    });
  });

  describe("getUserAuthStatus", () => {
    it("返回实时 banned/role/roleEnabled（规避 cookieCache 窗口）", async () => {
      const chain = makeChain("limit");
      chain.limit.mockResolvedValue([{ banned: true, banExpires: null, role: "normal-user", roleEnabled: false }]);
      selectMock.mockReturnValue(chain);

      expect(await getUserAuthStatus("u1")).toEqual({
        banned: true,
        role: "normal-user",
        roleEnabled: false,
        twoFactorEnabled: false,
      });
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["u1"]);
    });

    it("角色行缺失时 roleEnabled 默认 true", async () => {
      const chain = makeChain("limit");
      chain.limit.mockResolvedValue([{ banned: false, role: null, roleEnabled: null }]);
      selectMock.mockReturnValue(chain);

      expect(await getUserAuthStatus("u1")).toEqual({
        banned: false,
        role: null,
        roleEnabled: true,
        twoFactorEnabled: false,
      });
    });

    it("用户不存在返回 null", async () => {
      const chain = makeChain("limit");
      selectMock.mockReturnValue(chain);

      expect(await getUserAuthStatus("ghost")).toBeNull();
    });
  });

  describe("softDeleteUser / revokeUserCredentials", () => {
    it("软删除写入 DELETED 终态（禁用 + 匿名化 + 墓碑）并按 userId 限定", async () => {
      updateReturningMock.mockResolvedValue([{ id: "user-12345678-abcd" }]);
      selectMock.mockReturnValue(makeChain("limit"));

      expect(await softDeleteUser("user-12345678-abcd")).toBe(true);

      const setArg = setMock.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(setArg).toMatchObject({
        banned: true,
        banReason: "deleted",
        email: "deleted-user-123@deleted.local",
        name: "已删除用户",
      });
      expect(setArg?.updatedAt).toBeInstanceOf(Date);
      expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual(["user-12345678-abcd"]);
    });

    it("OAuth token 删除失败不阻断软删", async () => {
      updateReturningMock.mockResolvedValue([{ id: "u1" }]);
      selectMock.mockReturnValue(makeChain("limit"));
      deleteMock.mockClear();
      deleteMock
        .mockImplementationOnce(() => ({ where: deleteWhereMock }))
        .mockImplementationOnce(() => {
          throw new Error("db down");
        });

      await expect(softDeleteUser("u1")).resolves.toBe(true);
    });

    it("软删除同时销毁凭证：吊销 API Key + 删除会话（均按 userId）", async () => {
      updateReturningMock.mockResolvedValue([{ id: "u1" }]);
      selectMock.mockReturnValue(makeChain("limit"));

      await softDeleteUser("u1");

      // 第 1 次 update 写墓碑；第 2 次吊销历史 api_keys；第 3 次停用插件 apikey
      expect(updateMock).toHaveBeenCalledTimes(5);
      expect(updateMock.mock.calls[1]?.[0]).toBe(apiKeys);
      expect(updateMock.mock.calls[2]?.[0]).toBe(apikey);
      expect(extractSqlParams(updateWhereMock.mock.calls[1]?.[0])).toEqual(["u1"]);
      expect(extractSqlParams(updateWhereMock.mock.calls[2]?.[0])).toEqual(["u1", "default"]);
      expect(deleteMock).toHaveBeenCalledTimes(3); // sessions + oauth access + refresh
      expect(deleteMock.mock.calls[0]?.[0]).toBe(sessions);
      expect(extractSqlParams(deleteWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
    });

    it("目标不存在时返回 false 且不触碰凭证", async () => {
      updateReturningMock.mockResolvedValue([]);
      selectMock.mockReturnValue(makeChain("limit"));

      expect(await softDeleteUser("ghost")).toBe(false);
      expect(updateMock).toHaveBeenCalledTimes(1);
      expect(deleteMock).not.toHaveBeenCalled();
    });

    it("传入事务句柄时凭证销毁并入事务（与调用方原子性）", async () => {
      const txUpdateSet = mock();
      const txUpdateWhere = mock(async () => undefined);
      const txUpdate = mock(() => ({ set: txUpdateSet }));
      const txDeleteWhere = mock(async () => undefined);
      const txDelete = mock(() => ({ where: txDeleteWhere }));
      txUpdateSet.mockReturnValue({ where: txUpdateWhere });
      const tx = { update: txUpdate, delete: txDelete };

      await revokeUserCredentials("u1", tx as unknown as Parameters<typeof revokeUserCredentials>[1]);

      expect(txUpdate).toHaveBeenCalledTimes(2);
      expect(txUpdate.mock.calls[0]?.[0]).toBe(apiKeys);
      expect(txUpdate.mock.calls[1]?.[0]).toBe(apikey);
      const legacySet = txUpdateSet.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
      expect(legacySet).toMatchObject({ status: "revoked" });
      expect(legacySet?.revokedAt).toBeInstanceOf(Date);
      const pluginSet = txUpdateSet.mock.calls[1]?.[0] as Record<string, unknown> | undefined;
      expect(pluginSet).toMatchObject({ enabled: false });
      expect(pluginSet?.updatedAt).toBeInstanceOf(Date);
      expect(extractSqlParams(txUpdateWhere.mock.calls[0]?.[0])).toEqual(["u1"]);
      expect(extractSqlParams(txUpdateWhere.mock.calls[1]?.[0])).toEqual(["u1", "default"]);
      expect(txDelete).toHaveBeenCalledTimes(3); // sessions + oauth access + refresh
      expect(txDelete.mock.calls[0]?.[0]).toBe(sessions);
      expect(extractSqlParams(txDeleteWhere.mock.calls[0]?.[0])).toEqual(["u1"]);
      // 未落到全局连接（事务内不产生游离写入）
      expect(updateMock).not.toHaveBeenCalled();
      expect(deleteMock).not.toHaveBeenCalled();
    });

    it("未传事务时凭证销毁走全局连接并按 userId 限定", async () => {
      await revokeUserCredentials("u1");

      expect(updateMock).toHaveBeenCalledTimes(2);
      expect(updateMock.mock.calls[0]?.[0]).toBe(apiKeys);
      expect(updateMock.mock.calls[1]?.[0]).toBe(apikey);
      expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
      expect(extractSqlParams(updateWhereMock.mock.calls[1]?.[0])).toEqual(["u1", "default"]);
      expect(deleteMock).toHaveBeenCalledTimes(3);
      expect(deleteMock.mock.calls[0]?.[0]).toBe(sessions);
      expect(extractSqlParams(deleteWhereMock.mock.calls[0]?.[0])).toEqual(["u1"]);
    });
  });

  describe("getUserDashboardStats", () => {
    it("总数与活跃同口径（排除软删用户），并联取角色与组织数", async () => {
      const chain = makeChain("where");
      chain.where.mockResolvedValue([{ total: 42, active: 30 }]);
      selectMock.mockReturnValue(chain);
      countMock.mockResolvedValueOnce(5).mockResolvedValueOnce(3);

      expect(await getUserDashboardStats()).toEqual({
        totalUsers: 42,
        activeUsers: 30,
        totalRoles: 5,
        totalOrganizations: 3,
      });
      expect(extractSqlParams(chain.where.mock.calls[0]?.[0])).toEqual(["deleted-%@deleted.local"]);
      expect(countMock).toHaveBeenCalledTimes(2);
      // 并联计数：roles 表 + better-auth organization 插件表
      expect(countMock.mock.calls[0]?.[0]).toBe(rolesTable);
      expect(countMock.mock.calls[1]?.[0]).toBe(organizationTable);
    });

    it("统计无行且无角色/组织时收敛为 0", async () => {
      const chain = makeChain("where");
      chain.where.mockResolvedValue([]);
      selectMock.mockReturnValue(chain);
      countMock.mockResolvedValue(0);

      expect(await getUserDashboardStats()).toEqual({
        totalUsers: 0,
        activeUsers: 0,
        totalRoles: 0,
        totalOrganizations: 0,
      });
    });
  });
});
