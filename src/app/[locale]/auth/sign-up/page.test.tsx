/// <reference lib="dom" />

/**
 * P03 注册页（sign-up/page.tsx）测试：
 * - 未登录 → 渲染 AuthLayout 包裹的 Auth view="signUp"；
 * - 已登录 → redirect 到 /<locale>/dashboard；
 * - 非法 locale → 回退 DEFAULT_LOCALE 后重定向；
 * - generateMetadata 返回非空 title/description 且读取 auth-sign-up 字典。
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

const mockRedirect = mock((_path: string): never => {
  // 模拟 next/navigation 真实行为：redirect 抛出哨兵异常中断渲染
  throw new Error("NEXT_REDIRECT");
});
mock.module("next/navigation", () => ({ redirect: mockRedirect }));

const mockGetLocale = mock(async () => "zh-CN");
mock.module("next-intlayer/server", () => ({ getLocale: mockGetLocale }));

mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetIntlayer = mock((key: string) => ({
  title: `标题-${key}`,
  subtitle: `副标题-${key}`,
  registrationIdentifierUsername: "请使用用户名注册",
  registrationDisabled: "注册已关闭",
  registrationDisabledHint: "请联系管理员",
}));
mock.module("intlayer", () => ({ getIntlayer: mockGetIntlayer }));

const mockGetSession = mock(async () => ({ user: null }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: mockGetSession } } }));
let settingOverrides: Record<string, string> = {};
mock.module("@/data/system-settings", () => ({
  getSetting: async (key: string) => settingOverrides[key] ?? (key === "allow_registration" ? "true" : "email"),
}));

// 认证视图 stub（避免加载 @better-auth-ui 生态）
mock.module("@/components/auth/auth", () => ({
  Auth: (props: { view?: string }) => React.createElement("div", { "data-testid": "auth-view" }, props.view),
}));
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));

const { default: SignUpPage, generateMetadata } = await import("./page");

function renderHtml(el: React.ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(el);
  return container;
}

describe("SignUpPage（P03 注册页）", () => {
  it("应导出默认 async 函数组件", () => {
    expect(typeof SignUpPage).toBe("function");
  });

  it("未登录时渲染 AuthLayout 包裹的 signUp 视图", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    const container = renderHtml(await SignUpPage());
    expect(container.querySelector("[data-testid='auth-layout']")).not.toBeNull();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signUp");
  });

  it("getSession 以 headers 为参数调用", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    await SignUpPage();
    expect(mockGetSession).toHaveBeenCalledWith({ headers: expect.any(Headers) });
  });

  it("已登录时重定向到 /zh-CN/dashboard", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c" } });
    mockRedirect.mockClear();
    await expect(SignUpPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard");
  });

  it("非法 locale 回退默认语言后重定向", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    mockGetLocale.mockResolvedValue("xx");
    mockRedirect.mockClear();
    await expect(SignUpPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard");
  });

  it("注册关闭 → 渲染禁用提示且不渲染表单", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    settingOverrides = { allow_registration: "false" };
    const container = renderHtml(await SignUpPage());
    expect(container.querySelector("[data-testid='auth-view']")).toBeNull();
    expect(container.textContent).toContain("注册已关闭");
    expect(container.textContent).toContain("请联系管理员");
    settingOverrides = {};
  });

  it("用户名注册 → 渲染标识提示；历史 phone 回落邮箱", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    settingOverrides = { registration_identifier: "username" };
    let container = renderHtml(await SignUpPage());
    expect(container.textContent).toContain("请使用用户名注册");
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signUp");

    settingOverrides = { registration_identifier: "phone" };
    container = renderHtml(await SignUpPage());
    expect(container.textContent).not.toContain("请使用手机号注册");
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signUp");
    settingOverrides = {};
  });

  it("OAuth prompt=create 的已登录用户不跳 dashboard，继续渲染注册视图", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    mockRedirect.mockClear();
    const container = renderHtml(await SignUpPage({ searchParams: Promise.resolve({ oauth_query: "prompt=create" }) }));
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signUp");
  });

  it("generateMetadata 返回非空 title/description 并读取 auth-sign-up 字典", () => {
    mockGetIntlayer.mockClear();
    const meta = generateMetadata();
    expect(meta.title).toBe("标题-auth-sign-up");
    expect(meta.description).toBe("副标题-auth-sign-up");
    expect(mockGetIntlayer).toHaveBeenCalledWith("auth-sign-up");
  });
});
