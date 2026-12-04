import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  permissionTreeNodeSchema,
  roleCreateInputSchema,
  roleListItemSchema,
  rolesContract,
  roleUpdateInputSchema,
  roleUserSchema,
} from "./roles";

const isoDate = "2026-01-01T00:00:00.000Z";

describe("rolesContract 结构", () => {
  it("包含全部契约路由", () => {
    for (const key of ["list", "get", "create", "update", "delete", "users", "permissions"]) {
      expect(rolesContract[key as keyof typeof rolesContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("permissions 路由为 GET /roles/permissions-tree", () => {
    expect(getOpenAPIMeta(rolesContract.permissions)?.method).toBe("GET");
    expect(getOpenAPIMeta(rolesContract.permissions)?.path).toBe("/roles/permissions-tree");
  });
});

describe("roleListItemSchema（角色 DTO）", () => {
  it("接受合法角色", () => {
    const parsed = roleListItemSchema.parse({
      id: "r1",
      name: "editor",
      description: "编辑",
      permissions: ["users.view", "users.edit"],
      isBuiltin: false,
      enabled: true,
      createdAt: isoDate,
      updatedAt: isoDate,
    });
    expect(parsed.permissions).toContain("users.edit");
    expect(parsed).toMatchObject({ isBuiltin: false, enabled: true });
  });

  it("createdAt 非 ISO 拒绝", () => {
    expect(
      roleListItemSchema.safeParse({
        id: "r1",
        name: "editor",
        description: "",
        permissions: [],
        isBuiltin: false,
        enabled: true,
        createdAt: "2026",
        updatedAt: isoDate,
      }).success,
    ).toBe(false);
  });

  it("缺少 isBuiltin / enabled 拒绝（v2.2 必填 DTO 字段）", () => {
    expect(
      roleListItemSchema.safeParse({
        id: "r1",
        name: "editor",
        description: "",
        permissions: [],
        createdAt: isoDate,
        updatedAt: isoDate,
      }).success,
    ).toBe(false);
  });
});

describe("roleUserSchema（角色下用户）", () => {
  it("接受合法用户行", () => {
    expect(
      roleUserSchema.safeParse({
        id: "u1",
        name: "Alice",
        email: null,
        role: "normal-user",
      }).success,
    ).toBe(true);
  });

  it("role 接受自定义角色名（v2.2 目录精确匹配，非枚举）", () => {
    expect(roleUserSchema.safeParse({ id: "u1", name: "A", email: null, role: "editor" }).success).toBe(true);
    expect(roleUserSchema.safeParse({ id: "u1", name: "A", email: null, role: "custom-role" }).success).toBe(true);
  });
});

describe("permissionTreeNodeSchema（权限树节点）", () => {
  it("接受 key/label/group 三字段", () => {
    const parsed = permissionTreeNodeSchema.parse({
      key: "users.view",
      label: "查看用户列表",
      group: "users",
    });
    expect(parsed.group).toBe("users");
  });

  it("缺少 group 拒绝", () => {
    expect(permissionTreeNodeSchema.safeParse({ key: "users.view", label: "查看" }).success).toBe(false);
  });
});

describe("roleCreateInputSchema（新建角色）", () => {
  it("接受合法入参，permissions 缺省为空数组", () => {
    const parsed = roleCreateInputSchema.parse({ name: "editor", description: "编辑" });
    expect(parsed.permissions).toEqual([]);
  });

  it("空 name 拒绝", () => {
    expect(roleCreateInputSchema.safeParse({ name: "", description: "x" }).success).toBe(false);
  });

  it("name 超长（>50）拒绝", () => {
    expect(roleCreateInputSchema.safeParse({ name: "x".repeat(51), description: "x" }).success).toBe(false);
  });

  it("description 超长（>200）拒绝", () => {
    expect(roleCreateInputSchema.safeParse({ name: "editor", description: "x".repeat(201) }).success).toBe(false);
  });
});

describe("roleUpdateInputSchema（编辑角色）", () => {
  it("接受部分可选字段", () => {
    expect(roleUpdateInputSchema.safeParse({ id: "r1", name: "new-name" }).success).toBe(true);
    expect(roleUpdateInputSchema.safeParse({ id: "r1" }).success).toBe(true);
  });

  it("空 id 拒绝", () => {
    expect(roleUpdateInputSchema.safeParse({ id: "" }).success).toBe(false);
  });
});
