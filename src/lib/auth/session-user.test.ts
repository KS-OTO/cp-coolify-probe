/**
 * 会话用户类型工具测试（src/lib/auth/session-user.ts）
 *
 * - getUserRole：从任意对象安全读取 role 字符串；缺失/非字符串 → undefined
 * - isAdminUser：role === "admin" 判定
 */
import { describe, it, expect } from "bun:test";

import { getUserRole, isAdminUser } from "./session-user";

describe("getUserRole（安全读取 role）", () => {
  it("普通对象返回 role 字符串", () => {
    expect(getUserRole({ role: "admin" })).toBe("admin");
    expect(getUserRole({ id: "u1", role: "user" })).toBe("user");
  });

  it("role 字段缺失返回 undefined", () => {
    expect(getUserRole({ id: "u1" })).toBeUndefined();
  });

  it("role 为非字符串（数字/对象/null）返回 undefined", () => {
    expect(getUserRole({ role: 42 })).toBeUndefined();
    expect(getUserRole({ role: { nested: true } })).toBeUndefined();
    expect(getUserRole({ role: null })).toBeUndefined();
  });

  it("null / 非对象输入安全返回 undefined", () => {
    expect(getUserRole(null)).toBeUndefined();
    expect(getUserRole(undefined)).toBeUndefined();
    expect(getUserRole("string")).toBeUndefined();
    expect(getUserRole(42)).toBeUndefined();
  });

  it("类数组/函数对象无 role 也返回 undefined", () => {
    expect(getUserRole([])).toBeUndefined();
  });
});

describe("isAdminUser（管理员判定）", () => {
  it("role 为 admin 返回 true", () => {
    expect(isAdminUser({ role: "admin" })).toBe(true);
  });

  it("非 admin / 缺失 role 返回 false", () => {
    expect(isAdminUser({ role: "user" })).toBe(false);
    expect(isAdminUser({ id: "u1" })).toBe(false);
    expect(isAdminUser(null)).toBe(false);
    expect(isAdminUser(undefined)).toBe(false);
  });
});
