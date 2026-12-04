/**
 * v2.2 OAuth 拒绝码 → 登录页模糊文案映射测试（契约 §4.5，U3-01~04）。
 *
 * - 登录类 7 码统一模糊（loginDenied）；ACCOUNT_CONFLICT 可引导 emailConflict
 * - email_is_missing（302 URL 呈现参数）→ loginDenied
 * - 未知/空 → fallback
 * - 管理类码由 SA 层 message 承担（不经过本函数，防御性兜底返回 fallback）
 */
import { describe, expect, it } from "bun:test";

import { mapOAuthDenyToLoginMessage } from "./errors";

/** 登录页字典（与 auth-login 字典 key 同构） */
const loginDict = {
  loginDenied: "登录失败，请稍后重试",
  emailConflict: "该邮箱可能已注册，请使用邮箱密码登录",
} as Record<string, string | undefined>;

describe("U3-01 登录类 7 码 → 统一模糊", () => {
  const denyCodes = [
    "OAUTH_ROLE_NOT_CONFIGURED",
    "OAUTH_ROLE_DENIED",
    "OAUTH_PROVIDER_CONFIG_INVALID",
    "ROLE_DISABLED",
    "ROLE_NOT_FOUND",
    "USER_DISABLED",
  ];

  it.each(denyCodes)("%s → loginDenied", (code) => {
    expect(mapOAuthDenyToLoginMessage(code, loginDict, "fallback")).toBe("登录失败，请稍后重试");
  });

  it("ACCOUNT_CONFLICT → emailConflict 引导文案", () => {
    expect(mapOAuthDenyToLoginMessage("ACCOUNT_CONFLICT", loginDict, "fallback")).toBe(
      "该邮箱可能已注册，请使用邮箱密码登录",
    );
  });

  it("字典缺 emailConflict key 时 ACCOUNT_CONFLICT 回退 fallback", () => {
    expect(mapOAuthDenyToLoginMessage("ACCOUNT_CONFLICT", {}, "fallback")).toBe("fallback");
  });
});

describe("U3-03 email_is_missing（302 URL 呈现）", () => {
  it("email_is_missing → loginDenied（OAuth 拒绝统一呈现参数）", () => {
    expect(mapOAuthDenyToLoginMessage("email_is_missing", loginDict, "fallback")).toBe("登录失败，请稍后重试");
  });
});

describe("U3-02/U3-04 兜底", () => {
  it("管理类码（ROLE_NAME_RESERVED 等）→ fallback（SA 层 message 承担具体文案）", () => {
    expect(mapOAuthDenyToLoginMessage("ROLE_NAME_RESERVED", loginDict, "fallback")).toBe("fallback");
    expect(mapOAuthDenyToLoginMessage("BUILTIN_ROLE_LOCKED", loginDict, "fallback")).toBe("fallback");
    expect(mapOAuthDenyToLoginMessage("LAST_ADMIN", loginDict, "fallback")).toBe("fallback");
  });

  it("未知码/空值 → fallback", () => {
    expect(mapOAuthDenyToLoginMessage("SOME_NEW_CODE", loginDict, "fallback")).toBe("fallback");
    expect(mapOAuthDenyToLoginMessage(null, loginDict, "fallback")).toBe("fallback");
    expect(mapOAuthDenyToLoginMessage(undefined, loginDict, "fallback")).toBe("fallback");
  });
});
