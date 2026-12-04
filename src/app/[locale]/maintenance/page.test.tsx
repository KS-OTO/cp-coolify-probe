import React from "react";

/**
 * 用户故事：
 * P13 系统维护页：
 * 作为访问者访问维护页时，应看到「系统维护中」提示与「返回首页」入口，
 * 返回首页链接按当前语言本地化。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

const mockGetLocale = mock(async () => "zh-CN");
const mockGetLocalizedUrl = mock((path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`));
const mockGetIntlayer = mock((key: string) =>
  key === "error-pages"
    ? {
        forbiddenStatusLabel: "错误 403",
        forbiddenTitle: "没有访问权限",
        forbiddenDescription: "您没有访问此页面的权限",
        maintenanceStatusLabel: "维护中",
        maintenanceTitle: "系统维护中",
        maintenanceDescription: "我们正在升级系统，请稍后再试",
        backHome: "返回首页",
        goDashboard: "前往控制台",
      }
    : {},
);

mock.module("next-intlayer/server", () => ({ getLocale: mockGetLocale }));
mock.module("intlayer", () => ({
  getLocalizedUrl: mockGetLocalizedUrl,
  getIntlayer: mockGetIntlayer,
}));
mock.module("next/link", () => ({
  default: ({ href, children, ...rest }: Record<string, unknown>) =>
    // 测试环境无 Next.js Router 上下文，Link 替换为普通 <a>
    React.createElement("a", { href, ...rest }, children as React.ReactNode),
}));

const { default: MaintenancePage } = await import("./page");

beforeEach(() => {
  mockGetLocale.mockReset();
  mockGetLocalizedUrl.mockReset();
  mockGetLocale.mockResolvedValue("zh-CN");
  mockGetLocalizedUrl.mockImplementation((path: string, locale: string) =>
    path === "/" ? `/${locale}` : `/${locale}${path}`,
  );
});

describe("MaintenancePage（P13 系统维护页）", () => {
  it("应导出默认 async 函数组件", () => {
    expect(MaintenancePage).toBeDefined();
    expect(typeof MaintenancePage).toBe("function");
    expect(MaintenancePage.constructor.name).toBe("AsyncFunction");
  });

  it("渲染维护中文案与返回首页按钮", async () => {
    const html = renderToStaticMarkup(await MaintenancePage());
    expect(html).toContain("维护中");
    expect(html).toContain("系统维护中");
    expect(html).toContain("我们正在升级系统，请稍后再试");
    expect(html).toContain("返回首页");
  });

  it("渲染装饰状态码 503（错误页状态族）", async () => {
    const html = renderToStaticMarkup(await MaintenancePage());
    expect(html).toContain("503");
  });

  it("返回首页链接按当前语言本地化", async () => {
    const html = renderToStaticMarkup(await MaintenancePage());
    expect(mockGetLocalizedUrl).toHaveBeenCalledWith("/", "zh-CN");
    expect(html).toContain('href="/zh-CN"');
  });

  it("非法 locale 回退默认语言 zh-CN", async () => {
    mockGetLocale.mockResolvedValue("fr");
    await MaintenancePage();
    expect(mockGetLocalizedUrl).toHaveBeenCalledWith("/", "zh-CN");
  });
});
