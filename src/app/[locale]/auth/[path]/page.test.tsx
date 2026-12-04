/// <reference lib="dom" />

/**
 * 认证视图动态路由（auth/[path]/page.tsx）测试。
 *
 * 用户故事（A-40/F-02 + A-41 + A-60）：
 * - 官方内置视图段（含 `callback` / `error` / `redirect`）与已启用插件视图段
 *   都必须可访问（此前只汇总 magic-link/two-factor，官方视图 404）；
 * - magic-link 段仅在服务端能力 `magicLinkEnabled=true` 时放行（A-41 假能力）；
 * - 非法段 404；
 * - metadata 按 locale 走 `auth-flows` 字典（此前硬编码英文）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { renderToStaticMarkup } from "react-dom/server";

const mockNotFound = mock((): never => {
  throw new Error("NEXT_NOT_FOUND");
});
mock.module("next/navigation", () => ({ notFound: mockNotFound }));

mock.module("@/components/auth/auth", () => ({
  Auth: (props: { path?: string; view?: string }) =>
    React.createElement("div", { "data-testid": "auth-view" }, props.path ?? props.view),
}));
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));
mock.module("@/lib/auth/magic-link-plugin", () => ({
  magicLinkPlugin: () => ({
    viewPaths: { auth: { magicLink: "magic-link", magicLinkSent: "magic-link-sent" } },
  }),
}));
mock.module("@/lib/auth/two-factor-plugin", () => ({
  twoFactorPlugin: () => ({ viewPaths: { auth: { twoFactor: "two-factor" } } }),
}));
mock.module("@/lib/auth/email-otp-plugin", () => ({
  emailOtpPlugin: () => ({ viewPaths: { auth: { emailOtp: "email-otp" } } }),
}));

/** 能力面桩：默认邮件能力就绪 */
const mockGetAuthCapabilities = mock(async (): Promise<Record<string, unknown>> => ({
  emailDeliveryReady: true,
  magicLinkEnabled: true,
  emailOtpEnabled: true,
  deleteVerificationEnabled: true,
  changeEmailEnabled: true,
  twoFactorMethods: ["totp"],
}));
mock.module("@/lib/auth/config", () => ({
  parseTrustedProxies: () => [],
  buildAuthOptions: () => ({}),
  loadOAuthProviders: async () => [],
  getAuthCapabilities: () => mockGetAuthCapabilities(),
}));

/** intlayer 字典桩：按 locale 返回可辨识文案 */
mock.module("intlayer", () => ({
  getIntlayer: (key: string, locale?: string) => {
    if (key !== "auth-flows") return undefined;
    return {
      "metadata.error.title": `error-title-${locale}`,
      "metadata.error.description": `error-desc-${locale}`,
      "metadata.emailOtp.title": `email-otp-title-${locale}`,
      "metadata.emailOtp.description": `email-otp-desc-${locale}`,
      "metadata.fallback.title": `fallback-title-${locale}`,
      "metadata.fallback.description": `fallback-desc-${locale}`,
    };
  },
}));

const { default: AuthViewPage, generateMetadata } = await import("./page");

/**
 * 渲染页面为静态 HTML。
 *
 * @param path - 视图段
 * @param locale - locale（默认 zh-CN）
 * @returns HTML 字符串
 */
async function renderPage(path: string, locale = "zh-CN"): Promise<string> {
  const element = await AuthViewPage({ params: Promise.resolve({ path, locale }) });
  return renderToStaticMarkup(element);
}

beforeEach(() => {
  mockNotFound.mockClear();
  mockGetAuthCapabilities.mockClear();
  mockGetAuthCapabilities.mockImplementation(async () => ({
    emailDeliveryReady: true,
    magicLinkEnabled: true,
    emailOtpEnabled: true,
    deleteVerificationEnabled: true,
    changeEmailEnabled: true,
    twoFactorMethods: ["totp"],
  }));
});

describe("AuthViewPage（认证视图路由表）", () => {
  it("官方内置视图段 callback/error/redirect 均可渲染（A-40）", async () => {
    for (const path of ["callback", "error", "redirect"]) {
      const html = await renderPage(path);
      expect(html).toContain('data-testid="auth-layout"');
      expect(html).toContain(`>${path}<`);
    }
  });

  it("内置 sign-in/sign-up 段同样在白名单内（静态页优先，白名单不留缺口）", async () => {
    expect(await renderPage("sign-in")).toContain(">sign-in<");
    expect(await renderPage("verify-email")).toContain(">verify-email<");
  });

  it("插件视图段 two-factor 渲染挑战视图", async () => {
    expect(await renderPage("two-factor")).toContain(">two-factor<");
  });

  it("magic-link 段在能力就绪时放行", async () => {
    expect(await renderPage("magic-link")).toContain(">magic-link<");
  });

  it("email-otp 段在能力就绪时放行", async () => {
    expect(await renderPage("email-otp")).toContain(">email-otp<");
  });

  it("email-otp 段在服务端未注册插件时 404（A-41 假能力防线）", async () => {
    mockGetAuthCapabilities.mockImplementation(async () => ({
      emailDeliveryReady: false,
      magicLinkEnabled: false,
      emailOtpEnabled: false,
      deleteVerificationEnabled: false,
      changeEmailEnabled: false,
      twoFactorMethods: ["totp"],
    }));
    await expect(renderPage("email-otp")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("magic-link 段在服务端未注册端点时 404（A-41 假能力防线）", async () => {
    mockGetAuthCapabilities.mockImplementation(async () => ({
      emailDeliveryReady: false,
      magicLinkEnabled: false,
      deleteVerificationEnabled: false,
      changeEmailEnabled: false,
      twoFactorMethods: ["totp"],
    }));
    await expect(renderPage("magic-link")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("能力探测失败（全 false）时内置视图仍可访问", async () => {
    mockGetAuthCapabilities.mockImplementation(async () => ({
      emailDeliveryReady: false,
      magicLinkEnabled: false,
      deleteVerificationEnabled: false,
      changeEmailEnabled: false,
      twoFactorMethods: [],
    }));
    expect(await renderPage("callback")).toContain(">callback<");
  });

  it("非法段触发 notFound", async () => {
    await expect(renderPage("hack")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("空段（仅 /auth/）触发 notFound", async () => {
    await expect(renderPage("")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("generateMetadata（A-60：按 locale 取字典）", () => {
  it("已知视图段返回该 locale 的字典文案", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ path: "error", locale: "zh-HK" }),
    });
    expect(meta.title).toBe("error-title-zh-HK");
    expect(meta.description).toBe("error-desc-zh-HK");
  });

  it("email-otp 视图段使用专属字典文案", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ path: "email-otp", locale: "zh-CN" }),
    });
    expect(meta.title).toBe("email-otp-title-zh-CN");
    expect(meta.description).toBe("email-otp-desc-zh-CN");
  });

  it("未知视图段回退 fallback 文案（不留英文硬编码）", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ path: "unknown-view", locale: "en" }),
    });
    expect(meta.title).toBe("fallback-title-en");
    expect(meta.description).toBe("fallback-desc-en");
  });

  it("非法 locale 回退默认 locale", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ path: "callback", locale: "fr-FR" }),
    });
    expect(meta.title).toBe(`fallback-title-${"zh-CN"}`);
  });
});
