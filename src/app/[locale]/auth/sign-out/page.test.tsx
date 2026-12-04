/// <reference lib="dom" />

/**
 * P08 登出页（auth/sign-out/page.tsx）测试：
 * - 已登录访问 → 渲染官方 SignOut（挂载即登出）
 * - 未登录访问 → 重定向登录页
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
  throw new Error("NEXT_REDIRECT");
});
mock.module("next/navigation", () => ({ redirect: mockRedirect }));

const mockGetLocale = mock(async () => "zh-CN");
mock.module("next-intlayer/server", () => ({ getLocale: mockGetLocale }));

mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetIntlayer = mock((_key: string) =>
  _key === "auth-flows"
    ? {
        "metadata.signOut.title": "退出登录",
        "metadata.signOut.description": "正在退出登录",
      }
    : {
        title: "登录",
        subtitle: "登录以继续",
      },
);
mock.module("intlayer", () => ({ getIntlayer: mockGetIntlayer }));

const mockGetSession = mock(async () => ({ user: null }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: mockGetSession } } }));

mock.module("@/components/auth/sign-out", () => ({
  SignOut: () => React.createElement("div", { "data-testid": "sign-out-view" }, "SignOut"),
}));
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));

const { default: SignOutPage, generateMetadata } = await import("./page");

describe("SignOutPage（P08 登出页）", () => {
  it("已登录访问时渲染官方 SignOut 组件", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", name: "Alice" } });
    const html = renderToStaticMarkup(await SignOutPage());
    expect(html).toContain("sign-out-view");
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("未登录访问时重定向到 /zh-CN/auth/sign-in", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    await expect(SignOutPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/auth/sign-in");
  });

  it("generateMetadata 返回字典化标题与描述", () => {
    const metadata = generateMetadata();
    expect(metadata.title).toBe("退出登录");
    expect(metadata.description).toBe("正在退出登录");
  });
});
