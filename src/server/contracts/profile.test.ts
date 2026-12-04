import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  changePasswordInputSchema,
  profileContract,
  profileSchema,
  profileSessionSchema,
  profileUpdateInputSchema,
} from "./profile";

const isoDate = "2026-01-01T00:00:00.000Z";

const validProfile = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  emailVerified: true,
  image: null,
  bio: null,
  timezone: null,
  locale: null,
  role: "user",
  createdAt: isoDate,
};

describe("profileContract 结构", () => {
  it("包含全部契约路由", () => {
    for (const key of [
      "get",
      "update",
      "changePassword",
      // changeEmail 已移除（S2：无邮件基础设施 + 无凭证复核的接管链）
      "sessions",
      "revokeSession",
      "delete",
      "activities",
    ]) {
      expect(profileContract[key as keyof typeof profileContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("get 路由为 GET /profile", () => {
    expect(getOpenAPIMeta(profileContract.get)?.method).toBe("GET");
    expect(getOpenAPIMeta(profileContract.get)?.path).toBe("/profile");
  });
});

describe("profileSchema（资料 DTO）", () => {
  it("接受合法 DTO", () => {
    expect(profileSchema.parse(validProfile).role).toBe("user");
  });

  it("role 接受自定义角色名（v2.2 目录：不再枚举收口）", () => {
    expect(profileSchema.safeParse({ ...validProfile, role: "super" }).success).toBe(true);
    expect(profileSchema.safeParse({ ...validProfile, role: "custom-role" }).success).toBe(true);
  });

  it("role 超长（>100）拒绝", () => {
    expect(profileSchema.safeParse({ ...validProfile, role: "x".repeat(101) }).success).toBe(false);
  });
});

describe("profileUpdateInputSchema（更新资料）", () => {
  it("接受部分可选字段（至少一个）", () => {
    expect(profileUpdateInputSchema.safeParse({ name: "Bob" }).success).toBe(true);
    expect(profileUpdateInputSchema.safeParse({ bio: "hi" }).success).toBe(true);
    expect(profileUpdateInputSchema.safeParse({}).success).toBe(true);
  });

  it("bio 超长（>500）拒绝", () => {
    expect(profileUpdateInputSchema.safeParse({ bio: "x".repeat(501) }).success).toBe(false);
  });

  it("timezone 超长（>64）拒绝", () => {
    expect(profileUpdateInputSchema.safeParse({ timezone: "x".repeat(65) }).success).toBe(false);
  });

  it("locale 超长（>16）拒绝", () => {
    expect(profileUpdateInputSchema.safeParse({ locale: "x".repeat(17) }).success).toBe(false);
  });
});

describe("changePasswordInputSchema（修改密码）", () => {
  it("接受合法入参", () => {
    expect(changePasswordInputSchema.safeParse({ oldPassword: "old-pass", newPassword: "new-pass-123" }).success).toBe(
      true,
    );
  });

  it("新密码少于 8 位拒绝", () => {
    expect(changePasswordInputSchema.safeParse({ oldPassword: "old-pass", newPassword: "short" }).success).toBe(false);
  });

  it("旧密码为空拒绝", () => {
    expect(changePasswordInputSchema.safeParse({ oldPassword: "", newPassword: "new-pass-123" }).success).toBe(false);
  });
});

describe("changeEmailInputSchema 已移除（S2）", () => {
  it("契约不再导出 changeEmailInputSchema", () => {
    const mod = require("./profile") as Record<string, unknown>;
    expect(mod.changeEmailInputSchema).toBeUndefined();
  });
});

describe("profileSessionSchema（会话项）", () => {
  it("接受合法会话形状（含 isCurrent）", () => {
    const parsed = profileSessionSchema.parse({
      id: "s1",
      ipAddress: "127.0.0.1",
      userAgent: null,
      createdAt: isoDate,
      expiresAt: isoDate,
      isCurrent: true,
    });
    expect(parsed.isCurrent).toBe(true);
  });

  it("缺少 isCurrent 拒绝", () => {
    expect(
      profileSessionSchema.safeParse({
        id: "s1",
        ipAddress: null,
        userAgent: null,
        createdAt: isoDate,
        expiresAt: isoDate,
      }).success,
    ).toBe(false);
  });
});
