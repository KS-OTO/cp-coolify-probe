import { describe, expect, it } from "bun:test";

import {
  CAPTCHA_ENDPOINT_OPTIONS,
  CAPTCHA_PROVIDERS,
  CAPTCHA_SETTING_KEYS,
  DEFAULT_CAPTCHA_ENDPOINTS,
} from "./captcha-config";

describe("captcha-config（客户端/服务端共用常量）", () => {
  it("默认保护端点与官方 captcha 插件默认值一致", () => {
    expect([...DEFAULT_CAPTCHA_ENDPOINTS]).toEqual(["/sign-up/email", "/sign-in/email", "/request-password-reset"]);
  });

  it("端点选项包含默认端点且全部以 / 开头（去除 basePath 的 auth 路径）", () => {
    for (const endpoint of DEFAULT_CAPTCHA_ENDPOINTS) {
      expect(CAPTCHA_ENDPOINT_OPTIONS).toContain(endpoint);
    }
    for (const endpoint of CAPTCHA_ENDPOINT_OPTIONS) expect(endpoint.startsWith("/")).toBe(true);
  });

  it("存储键与管理端字段解耦（固定前缀）", () => {
    expect(Object.values(CAPTCHA_SETTING_KEYS).every((key) => key.startsWith("security.captcha."))).toBe(true);
  });

  it("当前供应商仅官方 Turnstile", () => {
    expect([...CAPTCHA_PROVIDERS]).toEqual(["cloudflare-turnstile"]);
  });
});
