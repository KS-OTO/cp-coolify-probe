/**
 * 后台管理 Schema 单元测试
 *
 * 用户故事：
 * - 作为管理员，我希望修改用户角色时校验 userId 与 role（仅 admin/user），防止无效输入
 * - 作为管理员，我希望启用/禁用用户时 disabled 为必填、reason 为可选禁用原因
 * - 作为管理员，我希望用户列表查询参数带分页与排序默认值，并拒绝非法页码
 * - 作为管理员，我希望新建角色时 name 必填、permissions 默认为空数组
 * - 作为管理员，我希望新建组织时 name 必填、parentId 可选（顶层组织不填）
 */
import { describe, it, expect } from "bun:test";

import {
  UpdateUserRoleSchema,
  ToggleUserStatusSchema,
  ListUsersQuerySchema,
  CreateRoleSchema,
  CreateOrganizationSchema,
} from "./admin";

describe("UpdateUserRoleSchema", () => {
  it("校验合法的 userId + role", () => {
    const result = UpdateUserRoleSchema.safeParse({
      userId: "user_abc123",
      role: "admin",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.userId).toBe("user_abc123");
      expect(result.data.role).toBe("admin");
    }
  });

  it("接受自定义角色名（v2.2 目录化；目录白名单校验在服务层）", () => {
    const result = UpdateUserRoleSchema.safeParse({
      userId: "user_abc123",
      role: "root",
    });
    expect(result.success).toBe(true);
  });

  it("拒绝空 userId", () => {
    const result = UpdateUserRoleSchema.safeParse({
      userId: "",
      role: "user",
    });
    expect(result.success).toBe(false);
  });

  it("拒绝缺失 userId", () => {
    const result = UpdateUserRoleSchema.safeParse({ role: "user" });
    expect(result.success).toBe(false);
  });
});

describe("ToggleUserStatusSchema", () => {
  it("disabled 为必填字段", () => {
    const result = ToggleUserStatusSchema.safeParse({ userId: "user_abc123" });
    expect(result.success).toBe(false);
  });

  it("disabled 必须为布尔值", () => {
    const result = ToggleUserStatusSchema.safeParse({
      userId: "user_abc123",
      disabled: "yes",
    });
    expect(result.success).toBe(false);
  });

  it("reason 可选：不传也能通过", () => {
    const result = ToggleUserStatusSchema.safeParse({
      userId: "user_abc123",
      disabled: false,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.disabled).toBe(false);
      expect(result.data.reason).toBeUndefined();
    }
  });

  it("校验合法的禁用请求（含 reason）", () => {
    const result = ToggleUserStatusSchema.safeParse({
      userId: "user_abc123",
      disabled: true,
      reason: "违规内容",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.disabled).toBe(true);
      expect(result.data.reason).toBe("违规内容");
    }
  });
});

describe("ListUsersQuerySchema", () => {
  it("空对象使用默认分页与排序", () => {
    const result = ListUsersQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.page).toBe(1);
      expect(result.data.pageSize).toBe(20);
      expect(result.data.sortBy).toBe("createdAt");
      expect(result.data.sortDirection).toBe("desc");
    }
  });

  it("search 可选", () => {
    const result = ListUsersQuerySchema.safeParse({ search: "bob" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.search).toBe("bob");
    }
  });

  it("不传 search 时为 undefined", () => {
    const result = ListUsersQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.search).toBeUndefined();
    }
  });

  it("拒绝非法 page（非数字字符串）", () => {
    const result = ListUsersQuerySchema.safeParse({ page: "abc" });
    expect(result.success).toBe(false);
  });

  it("拒绝 page 为 0", () => {
    const result = ListUsersQuerySchema.safeParse({ page: 0 });
    expect(result.success).toBe(false);
  });

  it("拒绝负 page", () => {
    const result = ListUsersQuerySchema.safeParse({ page: -1 });
    expect(result.success).toBe(false);
  });

  it("接受数字字符串 page（coerce 生效）", () => {
    const result = ListUsersQuerySchema.safeParse({ page: "2" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.page).toBe(2);
    }
  });
});

describe("CreateRoleSchema", () => {
  it("name 为必填字段", () => {
    const result = CreateRoleSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("拒绝空 name", () => {
    const result = CreateRoleSchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
  });

  it("permissions 默认为空数组", () => {
    const result = CreateRoleSchema.safeParse({ name: "viewer" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("viewer");
      expect(result.data.permissions).toEqual([]);
    }
  });

  it("校验带 permissions 的角色创建", () => {
    const result = CreateRoleSchema.safeParse({
      name: "editor",
      permissions: ["users:read", "users:write"],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.permissions).toHaveLength(2);
    }
  });
});

describe("CreateOrganizationSchema", () => {
  it("name 为必填字段", () => {
    const result = CreateOrganizationSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("拒绝空 name", () => {
    const result = CreateOrganizationSchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
  });

  it("parentId 可选：不传通过且为 undefined", () => {
    const result = CreateOrganizationSchema.safeParse({ name: "设计组" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("设计组");
      expect(result.data.parentId).toBeUndefined();
    }
  });

  it("parentId 可选：提供时通过", () => {
    const result = CreateOrganizationSchema.safeParse({
      name: "前端组",
      parentId: "org_parent_1",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.parentId).toBe("org_parent_1");
    }
  });
});
