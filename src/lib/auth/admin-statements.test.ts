/**
 * admin 权限语句常量测试（src/lib/auth/admin-statements.ts）。
 *
 * 锁定与官方 defaultStatements 的逐字对齐、admin 角色的 impersonate-admins
 * 追加项，以及平台角色 → 官方语句集的映射口径。
 */
import { describe, expect, it } from "bun:test";

import { defaultStatements } from "better-auth/plugins/admin/access";

import {
  ADMIN_DEFAULT_ROLE_STATEMENTS,
  ADMIN_SESSION_STATEMENTS,
  ADMIN_USER_STATEMENTS,
  adminStatementsForRole,
} from "./admin-statements";

describe("admin 语句常量", () => {
  it("user/session 语句与官方 defaultStatements 逐字一致", () => {
    expect([...ADMIN_USER_STATEMENTS]).toEqual(defaultStatements.user);
    expect([...ADMIN_SESSION_STATEMENTS]).toEqual(defaultStatements.session);
  });

  it("admin 角色 = 官方全集（含 impersonate-admins）", () => {
    const admin = ADMIN_DEFAULT_ROLE_STATEMENTS.admin;
    expect(admin?.user).toContain("impersonate");
    expect(admin?.user).toContain("impersonate-admins");
    expect(admin?.session).toEqual(["list", "revoke", "delete"]);
  });

  it("user 角色为空集（与官方 defaultRoles.user 同口径）", () => {
    expect(ADMIN_DEFAULT_ROLE_STATEMENTS.user).toEqual({ user: [], session: [] });
  });

  it("平台角色映射：admin / normal-user / paid-user / 自定义", () => {
    expect(adminStatementsForRole("admin")).toBe(ADMIN_DEFAULT_ROLE_STATEMENTS.admin);
    expect(adminStatementsForRole("normal-user")).toBe(ADMIN_DEFAULT_ROLE_STATEMENTS.user);
    expect(adminStatementsForRole("paid-user")).toBe(ADMIN_DEFAULT_ROLE_STATEMENTS.user);
    expect(adminStatementsForRole("custom-role")).toBeNull();
  });
});
