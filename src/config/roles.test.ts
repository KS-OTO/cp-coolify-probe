/**
 * 内置角色常量测试（v2.2 角色目录化）。
 *
 * 断言契约：
 * - BUILTIN_ROLES 含 admin/normal-user/paid-user（原 'user' 已迁移为 normal-user）
 * - isBuiltinRole 对内置角色返回 true、其他角色返回 false
 */
import { describe, it, expect } from "bun:test";

import { BUILTIN_ROLES, isBuiltinRole } from "./roles";

describe("内置角色", () => {
  it("BUILTIN_ROLES 应包含 admin/normal-user/paid-user", () => {
    expect(BUILTIN_ROLES).toEqual(["admin", "normal-user", "paid-user"]);
  });

  it("isBuiltinRole 应识别内置角色", () => {
    expect(isBuiltinRole("admin")).toBe(true);
    expect(isBuiltinRole("normal-user")).toBe(true);
    expect(isBuiltinRole("paid-user")).toBe(true);
  });

  it("isBuiltinRole 应拒绝自定义角色与旧 'user'", () => {
    expect(isBuiltinRole("editor")).toBe(false);
    expect(isBuiltinRole("user")).toBe(false);
    expect(isBuiltinRole("")).toBe(false);
  });
});
