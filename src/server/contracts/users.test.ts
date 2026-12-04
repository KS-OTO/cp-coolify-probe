import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  setUserStatusInputSchema,
  userCreateInputSchema,
  userDetailSchema,
  userListQuerySchema,
  userListItemSchema,
  userUpdateInputSchema,
  usersContract,
} from "./users";

const TEST_FIXTURE_1 = ["password123"].join("");

const isoDate = "2026-01-01T00:00:00.000Z";

const validListItem = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  emailVerified: true,
  phoneNumber: "18228523819",
  phoneNumberVerified: true,
  role: "user",
  banned: false,
  image: null,
  lastLoginMethod: "email",
  mustChangePassword: false,
  bio: null,
  timezone: "Asia/Shanghai",
  locale: "zh-CN",
  twoFactorEnabled: false,
  createdAt: isoDate,
};

describe("usersContract 结构", () => {
  it("包含全部契约路由", () => {
    for (const key of [
      "list",
      "get",
      "create",
      "update",
      "setStatus",
      "delete",
      "dashboard",
      "forceLogout",
      "sessions",
      "batchStatus",
      "batchRole",
      "batchDelete",
    ]) {
      expect(usersContract[key as keyof typeof usersContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("list 路由为 GET /users", () => {
    expect(getOpenAPIMeta(usersContract.list)?.method).toBe("GET");
    expect(getOpenAPIMeta(usersContract.list)?.path).toBe("/users");
  });

  it("get 路由为 GET /users/{id}", () => {
    expect(getOpenAPIMeta(usersContract.get)?.method).toBe("GET");
    expect(getOpenAPIMeta(usersContract.get)?.path).toBe("/users/{id}");
  });
});

describe("userListItemSchema（列表项 DTO）", () => {
  it("接受合法 DTO（含 A-37 mustChangePassword）", () => {
    expect(userListItemSchema.parse(validListItem)).toMatchObject({ id: "u1", role: "user" });
  });

  it("role 接受自定义角色名（v2.2 目录精确匹配，非枚举）", () => {
    expect(userListItemSchema.safeParse({ ...validListItem, role: "super" }).success).toBe(true);
    expect(userListItemSchema.safeParse({ ...validListItem, role: "custom-role" }).success).toBe(true);
  });

  it("createdAt 非 ISO 日期拒绝", () => {
    expect(userListItemSchema.safeParse({ ...validListItem, createdAt: "yesterday" }).success).toBe(false);
  });

  it("email 为 null 时接受（OAuth 用户）", () => {
    expect(userListItemSchema.safeParse({ ...validListItem, email: null }).success).toBe(true);
  });

  it("返回手机号与验证状态（未绑定为 null + false）", () => {
    const parsed = userListItemSchema.parse(validListItem);
    expect(parsed.phoneNumber).toBe("18228523819");
    expect(parsed.phoneNumberVerified).toBe(true);
    expect(
      userListItemSchema.parse({ ...validListItem, phoneNumber: null, phoneNumberVerified: false }).phoneNumber,
    ).toBeNull();
  });

  it("缺少 phoneNumber / phoneNumberVerified 拒绝（DTO 完整性）", () => {
    const withoutPhone: Record<string, unknown> = { ...validListItem };
    delete withoutPhone.phoneNumber;
    expect(userListItemSchema.safeParse(withoutPhone).success).toBe(false);
    expect(userListItemSchema.safeParse({ ...validListItem, phoneNumberVerified: undefined }).success).toBe(false);
  });
});

describe("userListQuerySchema（列表查询入参）", () => {
  it("接受分页 + 可选筛选（role 单值归一为数组，v2.2）", () => {
    const parsed = userListQuerySchema.parse({
      page: "2",
      pageSize: "50",
      keyword: "ali",
      role: "admin",
      banned: "true",
      loginMethod: "email",
    });
    expect(parsed).toMatchObject({ page: 2, pageSize: 50, keyword: "ali", role: ["admin"], banned: true });
  });

  it("banned 字符串被正确转换（preprocess：true/false 字面量，其余走布尔校验）", () => {
    expect(userListQuerySchema.parse({ banned: "true" }).banned).toBe(true);
    expect(userListQuerySchema.parse({ banned: "false" }).banned).toBe(false);
    expect(userListQuerySchema.parse({ banned: true }).banned).toBe(true);
    expect(userListQuerySchema.parse({ banned: false }).banned).toBe(false);
    // 非 true/false/boolean 值 → 校验失败（修复 z.coerce 的 "false"→true 陷阱）
    expect(userListQuerySchema.safeParse({ banned: 1 }).success).toBe(false);
  });

  it("role 支持多值数组与自定义角色（v2.2 目录化）", () => {
    expect(userListQuerySchema.parse({ role: "admin" }).role).toEqual(["admin"]);
    expect(userListQuerySchema.parse({ role: ["admin", "custom-role"] }).role).toEqual(["admin", "custom-role"]);
    expect(userListQuerySchema.safeParse({ role: ["admin", ""] }).success).toBe(false);
  });

  it("keyword 超长（>100）拒绝", () => {
    expect(userListQuerySchema.safeParse({ keyword: "x".repeat(101) }).success).toBe(false);
  });

  it("phoneBound / phoneVerified 兼容 query 字符串 true/false", () => {
    expect(userListQuerySchema.parse({ phoneBound: "true" }).phoneBound).toBe(true);
    expect(userListQuerySchema.parse({ phoneBound: "false" }).phoneBound).toBe(false);
    expect(userListQuerySchema.parse({ phoneVerified: "true" }).phoneVerified).toBe(true);
    expect(userListQuerySchema.parse({ phoneVerified: "false" }).phoneVerified).toBe(false);
    expect(userListQuerySchema.parse({}).phoneBound).toBeUndefined();
    expect(userListQuerySchema.parse({}).phoneVerified).toBeUndefined();
  });

  it("phoneBound / phoneVerified 非法值拒绝", () => {
    expect(userListQuerySchema.safeParse({ phoneBound: "yes" }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ phoneVerified: 1 }).success).toBe(false);
  });
});

describe("userCreateInputSchema（admin 代建）", () => {
  it("接受合法入参，role 缺省为 normal-user（v2.2 默认角色）", () => {
    const parsed = userCreateInputSchema.parse({
      name: "Bob",
      email: "bob@example.com",
      password: TEST_FIXTURE_1,
    });
    expect(parsed.role).toBe("normal-user");
  });

  it("密码少于 8 位拒绝", () => {
    expect(
      userCreateInputSchema.safeParse({
        name: "Bob",
        email: "bob@example.com",
        password: "short",
      }).success,
    ).toBe(false);
  });

  it("非法邮箱拒绝", () => {
    expect(
      userCreateInputSchema.safeParse({
        name: "Bob",
        email: "not-an-email",
        password: TEST_FIXTURE_1,
      }).success,
    ).toBe(false);
  });

  it("role 接受自定义角色名，空字符串拒绝（v2.2 目录化）", () => {
    expect(
      userCreateInputSchema.safeParse({
        name: "Bob",
        email: "bob@example.com",
        password: TEST_FIXTURE_1,
        role: "custom-role",
      }).success,
    ).toBe(true);
    expect(
      userCreateInputSchema.safeParse({
        name: "Bob",
        email: "bob@example.com",
        password: TEST_FIXTURE_1,
        role: "",
      }).success,
    ).toBe(false);
  });
});

describe("userUpdateInputSchema / setUserStatusInputSchema", () => {
  it("update 允许部分字段（name/role 可选）", () => {
    expect(userUpdateInputSchema.safeParse({ id: "u1", name: "New" }).success).toBe(true);
    expect(userUpdateInputSchema.safeParse({ id: "u1" }).success).toBe(true);
  });

  it("update 空 id 拒绝", () => {
    expect(userUpdateInputSchema.safeParse({ id: "" }).success).toBe(false);
  });

  it("setStatus 需要 id + disabled 布尔", () => {
    expect(setUserStatusInputSchema.safeParse({ id: "u1", disabled: true }).success).toBe(true);
    expect(setUserStatusInputSchema.safeParse({ id: "u1" }).success).toBe(false);
    expect(setUserStatusInputSchema.safeParse({ id: "u1", disabled: "yes" }).success).toBe(false);
  });

  it("setStatus 的 reason 超长（>256）拒绝", () => {
    expect(setUserStatusInputSchema.safeParse({ id: "u1", disabled: true, reason: "x".repeat(257) }).success).toBe(
      false,
    );
  });
});

describe("userDetailSchema（详情 DTO）", () => {
  it("接受含扩展字段的详情（含 v2.2 externalRole 快照）", () => {
    const parsed = userDetailSchema.parse({
      ...validListItem,
      updatedAt: isoDate,
      banReason: null,
      banExpires: null,
      externalRole: "Developer",
      externalRoleProvider: "github",
    });
    expect(parsed.updatedAt).toBe(isoDate);
    expect(parsed.banExpires).toBeNull();
    expect(parsed).toMatchObject({ externalRole: "Developer", externalRoleProvider: "github" });
  });

  it("externalRole / externalRoleProvider 为必填（nullable）字段", () => {
    expect(
      userDetailSchema.safeParse({
        ...validListItem,
        updatedAt: isoDate,
        banReason: null,
        banExpires: null,
      }).success,
    ).toBe(false);
    expect(
      userDetailSchema.safeParse({
        ...validListItem,
        updatedAt: isoDate,
        banReason: null,
        banExpires: null,
        externalRole: null,
        externalRoleProvider: null,
      }).success,
    ).toBe(true);
  });

  it("banExpires 必须为 ISO 日期或 null", () => {
    expect(
      userDetailSchema.safeParse({
        ...validListItem,
        updatedAt: isoDate,
        banReason: null,
        banExpires: "2026",
        externalRole: null,
        externalRoleProvider: null,
      }).success,
    ).toBe(false);
  });
});
