/// <reference lib="dom" />

/**
 * 设备授权审批页（auth/device/page.tsx）测试。
 *
 * - 未登录 → 重定向登录页，redirectTo 保留 `?user_code=`（登录后可直接审批）；
 * - 封禁残留会话 → 同上（防审批权限残留）；
 * - 已登录 → AuthLayout 包裹 DeviceApproval，并透传预填短码；
 * - 非法 locale → 回退默认语言；
 * - generateMetadata 读取 auth-device 字典。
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

mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetIntlayer = mock((key: string) => ({
  title: `标题-${key}`,
  subtitle: `副标题-${key}`,
}));
mock.module("intlayer", () => ({ getIntlayer: mockGetIntlayer }));

const mockGetSession = mock(async () => ({ user: { id: "u1", email: "a@b.c" } }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: mockGetSession } } }));

mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));
mock.module("@/components/auth/device/device-approval", () => ({
  DeviceApproval: (props: { initialUserCode?: string }) =>
    React.createElement(
      "div",
      { "data-testid": "device-approval", "data-code": props.initialUserCode ?? "" },
      "device-approval",
    ),
}));

const { default: DeviceAuthorizationPage, generateMetadata } = await import("./page");

function renderHtml(element: React.ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(element);
  return container;
}

describe("DeviceAuthorizationPage（设备授权审批页）", () => {
  it("未登录 → 重定向登录页并保留 user_code 深链", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockRedirect.mockClear();
    await expect(
      DeviceAuthorizationPage({
        params: Promise.resolve({ locale: "zh-CN" }),
        searchParams: Promise.resolve({ user_code: "ABCD2345" }),
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith(
      "/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fauth%2Fdevice%3Fuser_code%3DABCD2345",
    );
  });

  it("封禁残留会话 → 同样重定向登录页", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", banned: true } });
    mockRedirect.mockClear();
    await expect(
      DeviceAuthorizationPage({
        params: Promise.resolve({ locale: "zh-CN" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fauth%2Fdevice");
  });

  it("已登录 → AuthLayout 包裹 DeviceApproval 并透传预填短码", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    mockRedirect.mockClear();
    const container = renderHtml(
      await DeviceAuthorizationPage({
        params: Promise.resolve({ locale: "zh-CN" }),
        searchParams: Promise.resolve({ user_code: "ABCD2345" }),
      }),
    );
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='auth-layout']")).not.toBeNull();
    expect(container.querySelector("[data-testid='device-approval']")?.getAttribute("data-code")).toBe("ABCD2345");
  });

  it("数组形式 user_code 取首值；非法 locale 回退默认语言", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    mockRedirect.mockClear();
    await expect(
      DeviceAuthorizationPage({
        params: Promise.resolve({ locale: "xx" }),
        searchParams: Promise.resolve({ user_code: ["ZZZZ9999", "IGNORED"] }),
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith(
      "/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fauth%2Fdevice%3Fuser_code%3DZZZZ9999",
    );
  });

  it("getSession 以 headers 为参数调用", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    await DeviceAuthorizationPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({}),
    });
    expect(mockGetSession).toHaveBeenCalledWith({ headers: expect.any(Headers) });
  });

  it("generateMetadata 读取 auth-device 字典", () => {
    mockGetIntlayer.mockClear();
    const metadata = generateMetadata();
    expect(metadata.title).toBe("标题-auth-device");
    expect(metadata.description).toBe("副标题-auth-device");
    expect(mockGetIntlayer).toHaveBeenCalledWith("auth-device");
  });
});
