/**
 * mapAuthError 测试（表驱动）。
 *
 * 行为契约：
 * - 错误码精确匹配映射表（USER_ALREADY_EXISTS → emailExists 等）
 * - 字典缺 key 时回退 fallback（跨场景字典安全）
 * - 未知码 / 非对象错误 / 空错误体 → fallback
 * - 登录类模糊文案由调用方 fallback 提供（映射表不区分 INVALID_PASSWORD 等）
 */
import { describe, expect, it } from "bun:test";

import { mapAuthError } from "./errors";

const TEST_FIXTURE_1 = ["密码至少 8 个字符"].join("");
const TEST_FIXTURE_2 = ["该密码曾出现在泄露库中，请更换"].join("");

/** 注册场景字典（与 auth-register 字典 key 同构） */
const registerContent = {
  emailExists: "该邮箱已被注册",
  emailInvalid: "请输入有效的邮箱地址",
  passwordMinLength: TEST_FIXTURE_1,
} as Record<string, string | undefined>;

/** 登录场景字典（无 emailExists key） */
const loginContent = {
  emailInvalid: "请输入有效的邮箱地址",
  errorSigninFailed: "用户名或密码不正确",
} as Record<string, string | undefined>;

/** 构造 BetterFetchError 形状的错误对象（better-fetch 源码结构：status/statusText/error） */
function makeAuthError(code: string | undefined, message = "error"): unknown {
  return {
    status: 400,
    statusText: message,
    error: code ? { code, message } : { message },
  };
}

describe("mapAuthError", () => {
  it("2FA 账号锁定码映射到模糊 rateLimited 文案", () => {
    expect(
      mapAuthError(makeAuthError("ACCOUNT_TEMPORARILY_LOCKED"), { rateLimited: "尝试过多，请稍后再试" }, "fallback"),
    ).toBe("尝试过多，请稍后再试");
  });

  it("USER_ALREADY_EXISTS 映射到 emailExists", () => {
    expect(mapAuthError(makeAuthError("USER_ALREADY_EXISTS"), registerContent, "fallback")).toBe("该邮箱已被注册");
  });

  it("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL（v1.6.25 实测码）映射到 emailExists", () => {
    expect(mapAuthError(makeAuthError("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"), registerContent, "fallback")).toBe(
      "该邮箱已被注册",
    );
  });

  it("INVALID_EMAIL_OR_PASSWORD（登录模糊码）不区分，回退调用方 fallback", () => {
    expect(mapAuthError(makeAuthError("INVALID_EMAIL_OR_PASSWORD"), loginContent, "用户名或密码不正确")).toBe(
      "用户名或密码不正确",
    );
  });

  it("INVALID_EMAIL 映射到 emailInvalid", () => {
    expect(mapAuthError(makeAuthError("INVALID_EMAIL"), registerContent, "fallback")).toBe("请输入有效的邮箱地址");
  });

  it("PASSWORD_TOO_SHORT 映射到 passwordMinLength", () => {
    expect(mapAuthError(makeAuthError("PASSWORD_TOO_SHORT"), registerContent, "fallback")).toBe("密码至少 8 个字符");
  });

  it("登录场景字典缺 emailExists key 时回退 fallback", () => {
    expect(mapAuthError(makeAuthError("USER_ALREADY_EXISTS"), loginContent, "登录失败")).toBe("登录失败");
  });

  it("INVALID_PASSWORD 不区分（安全模糊），回退调用方 fallback", () => {
    expect(mapAuthError(makeAuthError("INVALID_PASSWORD"), loginContent, "用户名或密码不正确")).toBe(
      "用户名或密码不正确",
    );
  });

  it("未知错误码回退 fallback", () => {
    expect(mapAuthError(makeAuthError("SOME_NEW_CODE"), registerContent, "fallback")).toBe("fallback");
  });

  it("BANNED_USER（admin 封禁码，A-67）映射到 bannedUser", () => {
    const content = { bannedUser: "账号受限，请联系管理员" } as Record<string, string | undefined>;
    expect(mapAuthError(makeAuthError("BANNED_USER"), content, "fallback")).toBe("账号受限，请联系管理员");
  });

  it("BANNED_USER 在无 bannedUser key 的场景字典回退 fallback（不泄露服务端原文）", () => {
    expect(mapAuthError(makeAuthError("BANNED_USER"), registerContent, "操作失败")).toBe("操作失败");
  });

  it("PASSWORD_COMPROMISED（HIBP，A-36）映射到 passwordCompromised", () => {
    const content = {
      passwordCompromised: TEST_FIXTURE_2,
    } as Record<string, string | undefined>;
    expect(mapAuthError(makeAuthError("PASSWORD_COMPROMISED"), content, "fallback")).toBe(
      "该密码曾出现在泄露库中，请更换",
    );
  });

  it("无 code 的错误体回退 fallback", () => {
    expect(mapAuthError(makeAuthError(undefined), registerContent, "fallback")).toBe("fallback");
  });

  it("非对象错误回退 fallback", () => {
    expect(mapAuthError("plain string", registerContent, "fallback")).toBe("fallback");
    expect(mapAuthError(null, registerContent, "fallback")).toBe("fallback");
    expect(mapAuthError(undefined, registerContent, "fallback")).toBe("fallback");
  });

  it("普通 Error（无 error 体）回退 fallback", () => {
    expect(mapAuthError(new Error("network"), registerContent, "fallback")).toBe("fallback");
  });
});
