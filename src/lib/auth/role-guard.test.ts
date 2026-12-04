/**
 * 角色目录规则测试（契约 v2.2 §2.2/§4.3，U2-01~12 纯函数部分）。
 */
import { describe, expect, it } from "bun:test";

import {
  assertRoleMutation,
  isBuiltinRole,
  isReservedRoleName,
  MUST_CHANGE_PASSWORD_PATH,
  normalizeRoleName,
  resolveMustChangePasswordGate,
} from "./role-guard";

describe("U2-01 isBuiltinRole", () => {
  it("预置角色（admin/normal-user/paid-user）为 true", () => {
    expect(isBuiltinRole("admin")).toBe(true);
    expect(isBuiltinRole("normal-user")).toBe(true);
    expect(isBuiltinRole("paid-user")).toBe(true);
  });

  it("自定义角色与旧 'user' 为 false", () => {
    expect(isBuiltinRole("editor")).toBe(false);
    expect(isBuiltinRole("user")).toBe(false);
  });

  it("带空白输入 trim 后判定", () => {
    expect(isBuiltinRole(" admin ")).toBe(true);
  });
});

describe("U2-06 保留字归一（大小写/空白变体）", () => {
  it("预置名任意变体命中保留字", () => {
    expect(isReservedRoleName("admin")).toBe(true);
    expect(isReservedRoleName("Admin")).toBe(true);
    expect(isReservedRoleName(" ADMIN ")).toBe(true);
    expect(isReservedRoleName("normal-user")).toBe(true);
    expect(isReservedRoleName("Normal-User")).toBe(true);
    expect(isReservedRoleName("paid-user")).toBe(true);
  });

  it("自定义角色名不命中", () => {
    expect(isReservedRoleName("editor")).toBe(false);
    expect(isReservedRoleName("admin-x")).toBe(false);
  });
});

describe("U2-12 normalizeRoleName 目录精确匹配语义", () => {
  it("合法名称 trim 后返回", () => {
    expect(normalizeRoleName("  editor  ")).toBe("editor");
  });

  it("空串/纯空白 → null", () => {
    expect(normalizeRoleName("")).toBeNull();
    expect(normalizeRoleName("   ")).toBeNull();
  });

  it("含控制字符 → null（防 'ad\\nmin' 双写）", () => {
    expect(normalizeRoleName("ad\nmin")).toBeNull();
    expect(normalizeRoleName("ad\u0000min")).toBeNull();
  });
});

describe("U2-02~05 预置角色锁定矩阵", () => {
  it("U2-02 预置角色 delete → BUILTIN_ROLE_LOCKED", () => {
    expect(assertRoleMutation({ isBuiltin: true, name: "normal-user", action: "delete" })).toBe("BUILTIN_ROLE_LOCKED");
  });

  it("U2-03 预置角色 update 含 name/description/permissions → BUILTIN_ROLE_LOCKED", () => {
    expect(
      assertRoleMutation({
        isBuiltin: true,
        name: "normal-user",
        action: "update",
        updates: { permissions: ["x"], enabled: true },
      }),
    ).toBe("BUILTIN_ROLE_LOCKED");
  });

  it("U2-04 预置角色 update 仅 enabled → 允许（非 admin）", () => {
    expect(
      assertRoleMutation({
        isBuiltin: true,
        name: "normal-user",
        action: "update",
        updates: { enabled: false },
        nextEnabled: false,
      }),
    ).toBeNull();
    expect(
      assertRoleMutation({
        isBuiltin: true,
        name: "paid-user",
        action: "update",
        updates: { enabled: true },
        nextEnabled: true,
      }),
    ).toBeNull();
  });

  it("U2-05 admin 角色 enabled=false → BUILTIN_ROLE_LOCKED", () => {
    expect(
      assertRoleMutation({
        isBuiltin: true,
        name: "admin",
        action: "update",
        updates: { enabled: false },
        nextEnabled: false,
      }),
    ).toBe("BUILTIN_ROLE_LOCKED");
  });

  it("U2-05b admin 角色 enabled=true（保持/恢复）→ 允许", () => {
    expect(
      assertRoleMutation({
        isBuiltin: true,
        name: "admin",
        action: "update",
        updates: { enabled: true },
        nextEnabled: true,
      }),
    ).toBeNull();
  });

  it("U2-07 自定义角色 update/delete 正常路径 → 允许", () => {
    expect(
      assertRoleMutation({
        isBuiltin: false,
        name: "editor",
        action: "update",
        updates: { name: "editor2", permissions: ["a"] },
        nextEnabled: false,
      }),
    ).toBeNull();
    expect(assertRoleMutation({ isBuiltin: false, name: "editor", action: "delete" })).toBeNull();
  });

  it("U2-06b 创建预置名（含变体）→ ROLE_NAME_RESERVED", () => {
    expect(assertRoleMutation({ isBuiltin: false, name: "Admin", action: "create" })).toBe("ROLE_NAME_RESERVED");
    expect(assertRoleMutation({ isBuiltin: false, name: " paid-user", action: "create" })).toBe("ROLE_NAME_RESERVED");
  });

  it("U2-06c 创建自定义角色 → 允许", () => {
    expect(assertRoleMutation({ isBuiltin: false, name: "editor", action: "create" })).toBeNull();
  });
});

describe("A-37 resolveMustChangePasswordGate（首登强制改密拦截）", () => {
  it("未登录或标记未置位 → allow（零开销直通）", () => {
    expect(
      resolveMustChangePasswordGate({ signedIn: false, mustChangePassword: true, pathname: "/zh/admin/users" }),
    ).toEqual({
      action: "allow",
    });
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: false, pathname: "/zh/admin/users" }),
    ).toEqual({ action: "allow" });
  });

  it("标记置位访问业务页 → redirect 到 locale 化改密页", () => {
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/zh/admin/users" }),
    ).toEqual({ action: "redirect", to: `/zh${MUST_CHANGE_PASSWORD_PATH}` });
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/zh-HK/dashboard" }),
    ).toEqual({ action: "redirect", to: `/zh-HK${MUST_CHANGE_PASSWORD_PATH}` });
  });

  it("无 locale 前缀路径 → redirect 目标不带前缀", () => {
    expect(resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/dashboard" })).toEqual(
      { action: "redirect", to: MUST_CHANGE_PASSWORD_PATH },
    );
  });

  it("改密页本身与其子段 → allow（改密提交可达）", () => {
    expect(
      resolveMustChangePasswordGate({
        signedIn: true,
        mustChangePassword: true,
        pathname: `/zh${MUST_CHANGE_PASSWORD_PATH}`,
      }),
    ).toEqual({ action: "allow" });
    expect(
      resolveMustChangePasswordGate({
        signedIn: true,
        mustChangePassword: true,
        pathname: `/zh${MUST_CHANGE_PASSWORD_PATH}/change`,
      }),
    ).toEqual({ action: "allow" });
  });

  it("登出页 → allow（拒绝改密的逃生通道）", () => {
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/zh/auth/sign-out" }),
    ).toEqual({ action: "allow" });
  });

  it("静态资源与构建产物 → allow（资产不可重定向）", () => {
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/_next/static/chunk.js" }),
    ).toEqual({ action: "allow" });
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/favicon.ico" }),
    ).toEqual({ action: "allow" });
  });

  it("非白名单 auth 页（sign-in）与根路径 → redirect", () => {
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/zh/auth/sign-in" }),
    ).toEqual({ action: "redirect", to: `/zh${MUST_CHANGE_PASSWORD_PATH}` });
    expect(resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/" })).toEqual({
      action: "redirect",
      to: MUST_CHANGE_PASSWORD_PATH,
    });
  });

  it("query/hash 混入 pathname 时不参与判定", () => {
    expect(
      resolveMustChangePasswordGate({
        signedIn: true,
        mustChangePassword: true,
        pathname: `/zh${MUST_CHANGE_PASSWORD_PATH}?tab=1#x`,
      }),
    ).toEqual({ action: "allow" });
  });

  it("两段式以外路径不误判 locale（/admin 无前缀 → redirect 目标不带前缀）", () => {
    expect(
      resolveMustChangePasswordGate({ signedIn: true, mustChangePassword: true, pathname: "/admin/users" }),
    ).toEqual({ action: "redirect", to: MUST_CHANGE_PASSWORD_PATH });
  });
});
