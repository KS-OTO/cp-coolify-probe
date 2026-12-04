/**
 * 用户故事：作为 API 调用开发者，我希望 users 域 schema 的 W4 元数据
 * （id 组件命名 + examples）完整注册，以便 OpenAPI 生成器产出命名组件
 * 与示例（US-API-03/06）。
 *
 * 验收标准：
 * - 核心 DTO parse 可用
 * - W4 命名组件（UserListItem/UserDetail）在全局注册表可见
 */
import { describe, it, expect } from "bun:test";

import { userDetailSchema, userListItemSchema } from "./users-schemas";

describe("users-schemas（W13-c 拆分 + W4 元数据）", () => {
  const sampleUser = {
    id: "V1StGXR8_Z5jdHi6B-myT",
    name: "张三",
    email: "zhangsan@example.com",
    emailVerified: true,
    phoneNumber: null,
    phoneNumberVerified: false,
    role: "normal-user",
    banned: false,
    image: null,
    lastLoginMethod: null,
    mustChangePassword: false,
    createdAt: "2026-01-15T08:30:00Z",
  };

  it("userListItemSchema parse 可用", () => {
    const parsed = userListItemSchema.parse(sampleUser);

    expect(parsed.name).toBe("张三");
  });

  it("W4 命名组件已注册（UserListItem/UserDetail）", () => {
    const ids = [userListItemSchema, userDetailSchema].map(
      (s) => (s as unknown as { meta?: () => { id?: string } }).meta?.().id,
    );

    expect(ids).toContain("UserListItem");
    expect(ids).toContain("UserDetail");
  });

  it("userDetailSchema 覆盖 bio/timezone/locale/twoFactorEnabled 与 updatedAt", () => {
    const parsed = userDetailSchema.parse({
      ...sampleUser,
      updatedAt: "2026-01-16T10:05:00.000Z",
      banReason: null,
      banExpires: null,
      externalRole: null,
      externalRoleProvider: null,
      bio: "平台管理员",
      timezone: "Asia/Shanghai",
      locale: "zh-CN",
      twoFactorEnabled: true,
    });

    expect(parsed.bio).toBe("平台管理员");
    expect(parsed.timezone).toBe("Asia/Shanghai");
    expect(parsed.locale).toBe("zh-CN");
    expect(parsed.twoFactorEnabled).toBe(true);
    expect(parsed.updatedAt).toBe("2026-01-16T10:05:00.000Z");
  });

  it("userDetailSchema 允许偏好字段为空（未设置）", () => {
    const parsed = userDetailSchema.parse({
      ...sampleUser,
      updatedAt: "2026-01-16T10:05:00.000Z",
      banReason: null,
      banExpires: null,
      externalRole: null,
      externalRoleProvider: null,
      bio: null,
      timezone: null,
      locale: null,
      twoFactorEnabled: false,
    });

    expect(parsed.bio).toBeNull();
    expect(parsed.timezone).toBeNull();
    expect(parsed.locale).toBeNull();
  });
});
