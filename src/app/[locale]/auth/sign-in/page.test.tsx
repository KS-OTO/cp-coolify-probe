/// <reference lib="dom" />

/**
 * P02 登录页（sign-in/page.tsx）测试：
 * - 未登录 → 渲染 AuthLayout 包裹的 Auth view="signIn"；
 * - 已登录 → redirect 到 /<locale>/dashboard；
 * - 已登录但 banned（会话残留）→ 不重定向，渲染登录表单（避免
 *   sign-in ↔ dashboard 布局守卫的 ERR_TOO_MANY_REDIRECTS 循环，issue #73）；
 * - 非法 locale → 回退 DEFAULT_LOCALE 后重定向；
 * - generateMetadata 返回非空 title/description 且读取 auth-sign-in 字典。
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
}));
mock.module("intlayer", () => ({ getIntlayer: mockGetIntlayer }));

const mockGetSession = mock(async () => ({ user: null }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: mockGetSession } } }));

// 认证视图 stub（避免加载 @better-auth-ui 生态）
mock.module("@/components/auth/auth", () => ({
  Auth: (props: { view?: string }) => React.createElement("div", { "data-testid": "auth-view" }, props.view),
}));
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));

const { default: SignInPage, generateMetadata } = await import("./page");

function renderHtml(el: React.ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(el);
  return container;
}

describe("SignInPage（P02 登录页）", () => {
  it("应导出默认 async 函数组件", () => {
    expect(typeof SignInPage).toBe("function");
  });

  it("未登录时渲染 AuthLayout 包裹的 signIn 视图", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    const container = renderHtml(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(container.querySelector("[data-testid='auth-layout']")).not.toBeNull();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signIn");
  });

  it("getSession 以 headers 为参数调用", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    await SignInPage({ searchParams: Promise.resolve({}) });
    expect(mockGetSession).toHaveBeenCalledWith({ headers: expect.any(Headers) });
  });

  it("已登录时重定向到 /zh-CN/dashboard", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c" } });
    mockRedirect.mockClear();
    await expect(SignInPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard");
  });

  it("已登录但 banned=true（会话残留）→ 不重定向，渲染登录表单（防循环）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", banned: true } });
    mockRedirect.mockClear();
    const container = renderHtml(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signIn");
  });

  it("OAuth prompt=login 签名参数（sig）→ 已登录也不跳 dashboard", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    mockRedirect.mockClear();
    const container = renderHtml(await SignInPage({ searchParams: Promise.resolve({ sig: "signed-params" }) }));
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("signIn");
  });

  it("非法 locale 回退默认语言后重定向", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    mockGetLocale.mockResolvedValue("xx");
    mockRedirect.mockClear();
    await expect(SignInPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard");
  });

  it("generateMetadata 返回非空 title/description 并读取 auth-sign-in 字典", () => {
    mockGetIntlayer.mockClear();
    const meta = generateMetadata();
    expect(meta.title).toBe("标题-auth-sign-in");
    expect(meta.description).toBe("副标题-auth-sign-in");
    expect(mockGetIntlayer).toHaveBeenCalledWith("auth-sign-in");
  });
});
