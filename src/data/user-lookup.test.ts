/** 用户登录标识查询（username 注册/登录守卫）单测。 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const rows = mock<() => Promise<unknown[]>>(async () => []);
const chain = { from: () => chain, leftJoin: () => chain, where: () => chain, limit: () => rows() };
const select = mock(() => chain);
mock.module("@/db", () => ({ db: { select } }));

const { getUserByUsername, getUserByUsernameRoleStatus } = await import("./user-lookup");

beforeEach(() => {
  select.mockClear();
  rows.mockReset();
  rows.mockResolvedValue([]);
});

describe("user-lookup", () => {
  it("getUserByUsername 命中/未命中", async () => {
    rows.mockResolvedValueOnce([{ id: "u1" }]);
    await expect(getUserByUsername("alice")).resolves.toBe(true);
    await expect(getUserByUsername("bob")).resolves.toBe(false);
  });

  it("getUserByUsernameRoleStatus 返回邮箱与角色启用态", async () => {
    rows.mockResolvedValueOnce([{ email: "a@x.test", roleEnabled: false }]);
    await expect(getUserByUsernameRoleStatus("alice")).resolves.toEqual({
      email: "a@x.test",
      roleEnabled: false,
    });
    rows.mockResolvedValueOnce([]);
    await expect(getUserByUsernameRoleStatus("missing")).resolves.toBeNull();
  });
});
