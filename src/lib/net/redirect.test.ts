/**
 * isSafeInternalRedirect / appendRedirectParam 测试（A-76 验收：开放重定向负例）。
 *
 * 用户故事：作为被深链引导登录的用户，登录后应回到原站内页面；作为攻击者，
 * 我不能借 `?redirectTo=` 构造外跳钓鱼链接（E-12 三类负例：https://evil.test/x、
 * //evil.test/x、/\\evil.test）。
 */
import { describe, expect, it } from "bun:test";

import { appendRedirectParam, isSafeInternalRedirect } from "./redirect";

describe("isSafeInternalRedirect", () => {
  it("站内路径（可含 query/中文）→ true", () => {
    expect(isSafeInternalRedirect("/zh-CN/dashboard/settings/security")).toBe(true);
    expect(isSafeInternalRedirect("/en/admin/users?page=2")).toBe(true);
    expect(isSafeInternalRedirect("/zh-CN/dashboard/组织/@acme")).toBe(true);
  });

  it("开放重定向负例 → false", () => {
    expect(isSafeInternalRedirect("https://evil.test/x")).toBe(false);
    expect(isSafeInternalRedirect("http://evil.test/x")).toBe(false);
    expect(isSafeInternalRedirect("//evil.test/x")).toBe(false);
    expect(isSafeInternalRedirect("/\\evil.test")).toBe(false);
    expect(isSafeInternalRedirect("javascript:alert(1)")).toBe(false);
    expect(isSafeInternalRedirect("相对/路径")).toBe(false);
    expect(isSafeInternalRedirect("")).toBe(false);
    expect(isSafeInternalRedirect(null)).toBe(false);
    expect(isSafeInternalRedirect(undefined)).toBe(false);
  });

  it("控制字符 / 换行注入 → false", () => {
    expect(isSafeInternalRedirect("/ok\r\nSet-Cookie: a=b")).toBe(false);
    expect(isSafeInternalRedirect("/a\u0000b")).toBe(false);
    expect(isSafeInternalRedirect("/a\tb")).toBe(false);
  });
});

describe("appendRedirectParam", () => {
  it("合法目标 → 编码后追加 redirectTo 参数", () => {
    expect(appendRedirectParam("/zh-CN/auth/sign-in", "/zh-CN/dashboard?tab=a")).toBe(
      "/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fdashboard%3Ftab%3Da",
    );
  });

  it("非法/缺失目标 → 原样返回（不带参数）", () => {
    expect(appendRedirectParam("/zh-CN/auth/sign-in", "//evil.test")).toBe("/zh-CN/auth/sign-in");
    expect(appendRedirectParam("/zh-CN/auth/sign-in", null)).toBe("/zh-CN/auth/sign-in");
  });
});
