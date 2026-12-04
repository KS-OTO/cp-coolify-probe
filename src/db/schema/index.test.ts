/**
 * 用户故事：作为开发者，我需要通过统一的 barrel 入口导入所有 Drizzle schema 定义，
 * 以便在 drizzle.config.ts 和 db/index.ts 中集中引用，避免散落的多处 import。
 */
import { describe, it, expect, mock } from "bun:test";

// ============================================================
// Mock 子模块
// ============================================================

const usersExports = {
  users: { name: "users" },
  userRoleValues: ["admin", "user"],
  accounts: { name: "accounts" },
  sessions: { name: "sessions" },
  verifications: { name: "verifications" },
  usersRelations: {},
  accountsRelations: {},
  sessionsRelations: {},
};

mock.module("@/db/schema/users", () => usersExports);

describe("Schema barrel 导出 (src/db/schema/index.ts)", () => {
  it("应该正确 re-export users 模块的核心表定义", async () => {
    const barrel = await import("@/db/schema/index");

    expect(barrel.users).toEqual(usersExports.users);
    expect(barrel.accounts).toEqual(usersExports.accounts);
    expect(barrel.sessions).toEqual(usersExports.sessions);
    expect(barrel.verifications).toEqual(usersExports.verifications);
  });

  it("不应该包含未定义的属性", async () => {
    const barrel = await import("@/db/schema/index");

    expect("__unknown__" in barrel).toBe(false);
  });
});
