/// <reference lib="dom" />

/**
 * P11 注册结果页（register-result/page.tsx）测试。
 *
 * 用户故事（A-01 注册闭环 + P2-18 孤儿页接入）：
 * - 服务端要求邮箱验证且邮件**已投递**时，官方 `SignUp` 落本页（而非 `/dashboard`）；
 * - 页面显示「注册成功」标题/副标题，并复用官方 `VerifyEmail` 卡片
 *   （目标邮箱、60s 冷却重发、自助补录由卡片承担，本页面不重复实现）；
 * - 保留「去登录」出口；非法 locale 回退默认语言；
 * - generateMetadata 走 `auth-register-result` 字典（A-60 不硬编码）。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { renderToStaticMarkup } from "react-dom/server";

mock.module("intlayer", () => ({
  getIntlayer: (key: string) => ({
    title: `${key}-title`,
    subtitle: `${key}-subtitle`,
    openEmail: `${key}-openEmail`,
    signInNow: `${key}-signInNow`,
  }),
  getLocalizedUrl: (path: string, locale?: string) => (locale ? `/${locale}${path}` : path),
}));

const mockGetLocale = mock(async (): Promise<string> => "zh-CN");
mock.module("next-intlayer/server", () => ({
  getLocale: () => mockGetLocale(),
}));

// AuthLayout 内含 LanguageSwitcher（useLocale 需 Next router 上下文）→ 以壳层替身断言
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));

mock.module("@/components/auth/verify-email", () => ({
  VerifyEmail: () => React.createElement("div", { "data-testid": "verify-email-card" }),
}));

mock.module("@/components/ui/button", () => ({
  buttonVariants: (opts?: { variant?: string; size?: string }) => `btn-${opts?.size ?? "default"}`,
}));

const { default: RegisterResultPage, generateMetadata } = await import("./page");

/**
 * 渲染页面为静态 HTML。
 *
 * @returns container（已注入 innerHTML）
 */
async function renderHtml(): Promise<HTMLElement> {
  const element = await RegisterResultPage();
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(element);
  return container;
}

describe("RegisterResultPage（P11 注册结果页）", () => {
  it("渲染标题与副标题（字典驱动）", async () => {
    const container = await renderHtml();
    expect(container.textContent).toContain("auth-register-result-title");
    expect(container.textContent).toContain("auth-register-result-subtitle");
  });

  it("复用官方 VerifyEmail 卡片（目标邮箱 / 重发 / 补录不在本页重复实现）", async () => {
    const container = await renderHtml();
    expect(container.querySelector('[data-testid="verify-email-card"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="auth-layout"]')).not.toBeNull();
  });

  it("保留去登录出口且 href 带当前 locale 前缀", async () => {
    const container = await renderHtml();
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("/zh-CN/auth/sign-in");
    expect(anchor?.textContent).toContain("auth-register-result-signInNow");
  });

  it("非法 locale 回退默认语言生成链接", async () => {
    mockGetLocale.mockImplementationOnce(async () => "fr-FR");
    const container = await renderHtml();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/zh-CN/auth/sign-in");
  });

  it("generateMetadata 返回字典文案", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });
    expect(meta.title).toBe("auth-register-result-title");
    expect(meta.description).toBe("auth-register-result-subtitle");
  });
});
