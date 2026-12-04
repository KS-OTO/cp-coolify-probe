/// <reference lib="dom" />

/**
 * U08 设置组动态路由（dashboard/settings/[path]/page.tsx）测试。
 *
 * - account / security / organizations 走官方 `Settings`（A-75：hideNav，
 *   统一 Tab 由布局层 `SettingsTabsNav` 提供）
 * - preferences 走业务偏好组件（A-75：静态路由已删除，此处为唯一渲染体）
 * - api-keys 走官方 ApiKeys 视图
 * - security 段额外渲染 `RecentLogins`（A-70：server component 无法作为
 *   客户端 `SecuritySettings` 的 JSX child，故挂在路由层）
 * - 非法路径 → 404；未登录 → 重定向登录页并保留深链 redirectTo（A-76）
 * - 会话缓存命中时种子化 QueryClient 并跳过 ensureSession（F1）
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

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { renderToStaticMarkup } from "react-dom/server";

import { appendRedirectParam, isSafeInternalRedirect } from "@/lib/net/redirect";

const mockNotfound = mock((): never => {
  throw new Error("NEXT_NOT_FOUND");
});
const mockRedirect = mock((_path: string): never => {
  throw new Error("NEXT_REDIRECT");
});
mock.module("next/navigation", () => ({
  notFound: mockNotfound,
  redirect: mockRedirect,
  usePathname: () => "/zh-CN/dashboard/settings/security",
  useRouter: () => ({ push: mock(), replace: mock(), refresh: mock(), back: mock() }),
}));

mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockEnsureSession = mock(async () => ({
  user: { id: "u1", email: "a@b.c" },
}));
const mockSessionOptions = mock(() => ({ queryKey: ["auth", "getSession"] }));
mock.module("@better-auth-ui/core/server", () => ({
  ensureSessionServer: mockEnsureSession,
  sessionOptionsServer: mockSessionOptions,
}));

// F1：页面复用请求级会话缓存并种子化 QueryClient
const mockGetCachedSession = mock(async () => ({
  user: { id: "u1", email: "a@b.c" },
}));
mock.module("@/lib/auth/cached-session", () => ({
  getCachedSession: mockGetCachedSession,
}));

const mockSetQueryData = mock(() => undefined);
function makeQueryClient(): QueryClient {
  const client = new QueryClient();
  const original = client.setQueryData.bind(client);
  client.setQueryData = ((...args: Parameters<QueryClient["setQueryData"]>) => {
    mockSetQueryData(...(args as []));
    return original(...args);
  }) as QueryClient["setQueryData"];
  return client;
}
mock.module("@/lib/auth/query-client", () => ({
  getQueryClient: () => makeQueryClient(),
}));

mock.module("@/lib/auth", () => ({ auth: { id: "auth-stub" } }));

// 视图 stub（避免加载官方组件树与 @better-auth-ui 生态）
mock.module("@/components/auth/settings/settings", () => ({
  Settings: ({ path, hideNav }: { path: string; hideNav?: boolean }) =>
    React.createElement(
      "div",
      {
        "data-testid": "settings",
        "data-path": path,
        "data-hidenav": hideNav ? "1" : "0",
      },
      "Settings",
    ),
}));
mock.module("@/components/auth/settings/security/recent-logins", () => ({
  RecentLogins: () => React.createElement("div", { "data-testid": "recent-logins" }, "RecentLogins"),
}));
mock.module("@/lib/auth/organization-plugin", () => ({
  organizationPlugin: () => ({
    viewPaths: { settings: { organizations: "organizations" } },
  }),
}));
mock.module("@/app/[locale]/dashboard/settings/preferences/preferences-settings", () => ({
  PreferencesSettings: () => React.createElement("div", { "data-testid": "preferences" }, "Preferences"),
}));
mock.module("@/components/auth/api-key/api-keys", () => ({
  ApiKeys: () => React.createElement("div", { "data-testid": "api-keys" }, "ApiKeys"),
}));

// 故意动态导入：必须先注册全部 mock.module 再求值被测页面模块
//（mock 边界用例，静态导入会让真实模块先于 mock 求值）
const { default: SettingsPathPage } = await import("./page");

/** 真实 QueryClientProvider 包裹（HydrationBoundary 需要 context；页面种子化走 mock spy） */
async function renderSettingsPage(locale: string, path: string): Promise<string> {
  const client = new QueryClient();
  const element = await SettingsPathPage({
    params: Promise.resolve({ locale, path }),
  });
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, element));
}

/** 置为未登录态并清空上一次 redirect 记录，返回本次重定向目标 */
async function captureSignInRedirect(locale: string, path: string): Promise<string> {
  mockGetCachedSession.mockResolvedValue(null);
  mockEnsureSession.mockResolvedValue(null);
  mockRedirect.mockClear();
  await expect(SettingsPathPage({ params: Promise.resolve({ locale, path }) })).rejects.toThrow("NEXT_REDIRECT");
  return mockRedirect.mock.calls[0]?.[0] as string;
}

describe("SettingsPathPage（U08 设置组动态路由）", () => {
  it("account 路径交由官方 Settings 渲染并关闭其自带 Tab（A-75 统一 Tab）", async () => {
    const html = await renderSettingsPage("zh-CN", "account");
    expect(html).toContain('data-testid="settings"');
    expect(html).toContain('data-path="account"');
    expect(html).toContain('data-hidenav="1"');
    expect(html).not.toContain('data-testid="recent-logins"');
  });

  it("security 路径渲染官方 Settings 与最近登录卡片（A-70）", async () => {
    const html = await renderSettingsPage("zh-CN", "security");
    expect(html).toContain('data-path="security"');
    expect(html).toContain('data-testid="recent-logins"');
    // 最近登录挂在安全内容之后（活跃会话卡片下方），不出现在其它段
    expect(html.indexOf('data-path="security"')).toBeLessThan(html.indexOf('data-testid="recent-logins"'));
  });

  it("organizations 路径（organization 插件设置页）交由官方 Settings 渲染", async () => {
    const html = await renderSettingsPage("zh-CN", "organizations");
    expect(html).toContain('data-path="organizations"');
  });

  it("preferences 路径渲染业务偏好组件（静态路由已删除，此处为唯一渲染体）", async () => {
    const html = await renderSettingsPage("zh-CN", "preferences");
    expect(html).toContain('data-testid="preferences"');
    expect(html).not.toContain('data-testid="settings"');
  });

  it("api-keys 路径渲染 ApiKeys 设置视图（#135/#136）", async () => {
    mockGetCachedSession.mockResolvedValue({
      user: { id: "u1", email: "a@b.c" },
    });
    const html = await renderSettingsPage("zh-CN", "api-keys");
    expect(html).toContain('data-testid="api-keys"');
  });

  it("非法路径触发 notFound（404）", async () => {
    await expect(
      SettingsPathPage({
        params: Promise.resolve({ locale: "zh-CN", path: "hack" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotfound).toHaveBeenCalled();
  });

  it("未登录重定向登录页并保留站内深链（A-76 合法态）", async () => {
    const target = await captureSignInRedirect("zh-CN", "preferences");
    expect(target).toBe("/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fdashboard%2Fsettings%2Fpreferences");
    expect(new URL(target, "http://localhost").searchParams.get("redirectTo")).toBe(
      "/zh-CN/dashboard/settings/preferences",
    );
  });

  it("非法 locale 回退默认语言后深链仍是站内路径（A-76 非法态不外泄）", async () => {
    const target = await captureSignInRedirect("//evil.test", "security");
    expect(target.startsWith("/zh-CN/auth/sign-in?redirectTo=")).toBe(true);
    expect(isSafeInternalRedirect(target)).toBe(true);
    expect(new URL(target, "http://localhost").searchParams.get("redirectTo")).toBe(
      "/zh-CN/dashboard/settings/security",
    );
  });

  it("非站内回跳目标不拼 redirectTo（appendRedirectParam 两态之非法侧）", () => {
    expect(appendRedirectParam("/zh-CN/auth/sign-in", "https://evil.test/x")).toBe("/zh-CN/auth/sign-in");
    expect(appendRedirectParam("/zh-CN/auth/sign-in", "//evil.test/x")).toBe("/zh-CN/auth/sign-in");
    expect(appendRedirectParam("/zh-CN/auth/sign-in", null)).toBe("/zh-CN/auth/sign-in");
    expect(appendRedirectParam("/zh-CN/auth/sign-in", "/zh-CN/dashboard/settings/account")).toBe(
      "/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fdashboard%2Fsettings%2Faccount",
    );
  });

  it("会话缓存命中时种子化 QueryClient 且跳过 ensureSession（F1）", async () => {
    mockGetCachedSession.mockResolvedValue({
      user: { id: "u1", email: "a@b.c" },
    });
    mockEnsureSession.mockClear();
    mockSetQueryData.mockClear();
    const html = await renderSettingsPage("zh-CN", "account");
    expect(html).toContain('data-testid="settings"');
    expect(mockSetQueryData).toHaveBeenCalledWith(["auth", "getSession"], {
      user: { id: "u1", email: "a@b.c" },
    });
    expect(mockEnsureSession).not.toHaveBeenCalled();
  });
});
