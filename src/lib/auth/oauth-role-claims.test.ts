/**
 * 外部角色 claim 归一化：表驱动单测。
 *
 * 关键回归：Casdoor `id_token.roles` 为对象数组（`{owner,name,…}`），
 * 仅接受字符串会让角色被静默过滤为空（d1 实测 2026-11-25，登录全拒
 * `OAUTH_ROLE_NOT_CONFIGURED`）。
 */
import { describe, expect, it } from "bun:test";

import { extractExternalRoles } from "./oauth-role-claims";

describe("extractExternalRoles（role_claim 提取）", () => {
  it("roles：字符串数组多值，非字符串项丢弃", () => {
    expect(extractExternalRoles("roles", { roles: ["a", "b"] })).toEqual(["a", "b"]);
    expect(extractExternalRoles("roles", { roles: ["a", 42] })).toEqual(["a"]);
  });

  it("roles：Casdoor id_token 对象数组取 name", () => {
    const roles = [
      { owner: "user-test-cn", name: "role-app-paid-user", displayName: "付费" },
      { owner: "user-test-cn", name: "role-cp-admin-user" },
    ];
    expect(extractExternalRoles("roles", { roles })).toEqual(["role-app-paid-user", "role-cp-admin-user"]);
  });

  it("roles：对象/字符串混排、role 键兜底、无法解析项丢弃", () => {
    const roles = ["role-a", { name: "role-b" }, { role: "role-c" }, { owner: "o" }, 42, ""];
    expect(extractExternalRoles("roles", { roles })).toEqual(["role-a", "role-b", "role-c"]);
  });

  it("roles：单值字符串包装、缺失返回空数组", () => {
    expect(extractExternalRoles("roles", { roles: "single" })).toEqual(["single"]);
    expect(extractExternalRoles("roles", {})).toEqual([]);
  });

  it("type：单值包装", () => {
    expect(extractExternalRoles("type", { type: "normal-user" })).toEqual(["normal-user"]);
    expect(extractExternalRoles("type", {})).toEqual([]);
  });

  it("none：恒空", () => {
    expect(extractExternalRoles("none", { roles: ["a"] })).toEqual([]);
  });
});
