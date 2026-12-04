import React from "react";

/**
 * 用户故事：
 * P12 403 无权限页（Next.js forbidden 约定）：
 * 作为被守卫拒绝的用户，应看到「没有访问权限」403 页面与「返回首页」入口，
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

const { default: ForbiddenPage } = await import("./forbidden");

beforeEach(() => {
  mockGetLocale.mockReset();
  mockGetLocalizedUrl.mockReset();
  mockGetLocale.mockResolvedValue("zh-CN");
  mockGetLocalizedUrl.mockImplementation((path: string, locale: string) =>
    path === "/" ? `/${locale}` : `/${locale}${path}`,
  );
});

describe("ForbiddenPage（P12 403 页）", () => {
  it("应导出默认 async 函数组件", () => {
    expect(ForbiddenPage).toBeDefined();
    expect(typeof ForbiddenPage).toBe("function");
    expect(ForbiddenPage.constructor.name).toBe("AsyncFunction");
  });

  it("渲染 403 状态族（Badge 状态标签 + 装饰 403 + 主次操作）", async () => {
    const html = renderToStaticMarkup(await ForbiddenPage());
    expect(html).toContain("错误 403");
    expect(html).toContain("没有访问权限");
    expect(html).toContain("您没有访问此页面的权限");
    expect(html).toContain("返回首页");
    expect(html).toContain("前往控制台");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("403");
  });

  it("返回首页链接按当前语言本地化", async () => {
    const html = renderToStaticMarkup(await ForbiddenPage());
    expect(mockGetLocalizedUrl).toHaveBeenCalledWith("/", "zh-CN");
    expect(html).toContain('href="/zh-CN"');
  });

  it("非法 locale 回退默认语言 zh-CN", async () => {
    mockGetLocale.mockResolvedValue("fr");
    await ForbiddenPage();
    expect(mockGetLocalizedUrl).toHaveBeenCalledWith("/", "zh-CN");
  });
});
