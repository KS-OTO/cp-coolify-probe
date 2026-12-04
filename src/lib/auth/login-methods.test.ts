/**
 * 登录方式设置值单测（管理端 ↔ system_settings ↔ 能力面共用）。
 */
import { describe, expect, it } from "bun:test";

import {
  DEFAULT_LOGIN_METHODS,
  LOGIN_METHODS_SETTING_KEY,
  parseLoginMethods,
  serializeLoginMethods,
} from "./login-methods";

describe("login-methods", () => {
  it("存储键固定为 auth.login_methods", () => {
    expect(LOGIN_METHODS_SETTING_KEY).toBe("auth.login_methods");
  });

  it("缺失/非法/空数组回落默认（仅邮箱 + 密码）", () => {
    for (const raw of [null, undefined, "", "not-json", "true", "{}", "[]", '["unknown"]']) {
      expect(parseLoginMethods(raw)).toEqual([...DEFAULT_LOGIN_METHODS]);
    }
  });

  it("解析合法数组、去重并过滤未受支持值", () => {
    expect(parseLoginMethods('["magic_link","magic_link","email_otp","bogus"]')).toEqual(["magic_link", "email_otp"]);
  });

  it("序列化保持顺序并去重", () => {
    expect(serializeLoginMethods(["password", "magic_link", "password"])).toBe('["password","magic_link"]');
    expect(parseLoginMethods(serializeLoginMethods(["email_otp"]))).toEqual(["email_otp"]);
  });
});
