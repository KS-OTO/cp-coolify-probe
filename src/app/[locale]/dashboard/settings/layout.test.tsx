import React from "react";

/**
 * 用户故事：
 * U08 设置组布局（/dashboard/settings）：
 * 作为已登录用户访问设置组子路由时，应看到「个人设置」标题与副标题（字典化，
 * 随 locale 变化）并渲染 children。
 *
 * 实现说明：
 * - 布局为 async Server Component 纯壳：鉴权由父布局（dashboard/layout.tsx）
 *   统一守卫（v2.1.1 dev 审计 ARCH-1），本布局不再 getSession / redirect。
 * - 标题/副标题经 getIntlayer("settings", locale) 读取，测试 mock 该模块。
 */
import { describe, it, expect, mock } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

// 布局为 Server Component，经 getIntlayer("settings", locale) 读取标题/副标题
mock.module("intlayer", () => ({
  getIntlayer: (_key: string, locale: string) => ({
    title: locale === "en" ? "Settings" : "个人设置",
    subtitle: locale === "en" ? "Manage your profile, security and preferences" : "管理您的个人资料、安全与偏好",
  }),
}));

// A-75 统一 Tab 导航是客户端组件（依赖 useAuth 上下文），布局测试以替身呈现
mock.module("./settings-tabs-nav", () => ({
  SettingsTabsNav: () => React.createElement("nav", { "data-testid": "tabs-nav" }, "Tab 导航"),
}));

const { default: SettingsLayout } = await import("./layout");

function callLayout(locale: string, children?: unknown) {
  return SettingsLayout({
    children: (children as React.ReactNode) ?? null,
    params: Promise.resolve({ locale }),
  });
}

describe("SettingsLayout（U08 设置聚合壳布局）", () => {
  it("应导出默认 async 函数组件", () => {
    expect(SettingsLayout).toBeDefined();
    expect(typeof SettingsLayout).toBe("function");
    expect(SettingsLayout.constructor.name).toBe("AsyncFunction");
  });

  it("zh-CN 下渲染「个人设置」标题、副标题与 children", async () => {
    const result = await callLayout("zh-CN", React.createElement("div", { "data-testid": "child" }, "子内容"));
    const html = renderToStaticMarkup(result);
    expect(html).toContain("个人设置");
    expect(html).toContain("管理您的个人资料、安全与偏好");
    expect(html).toContain("子内容");
  });

  it("en 下渲染英文标题与副标题（locale 感知）", async () => {
    const result = await callLayout("en", React.createElement("div", null, "child"));
    const html = renderToStaticMarkup(result);
    expect(html).toContain("Settings");
    expect(html).toContain("Manage your profile, security and preferences");
  });

  it("A-75：统一 Tab 导航渲染在 children 之上（设置组各段共享同一组 Tab）", async () => {
    const result = await callLayout("zh-CN", React.createElement("div", null, "子页面内容"));
    const html = renderToStaticMarkup(result);
    expect(html).toContain('data-testid="tabs-nav"');
    expect(html.indexOf('data-testid="tabs-nav"')).toBeLessThan(html.indexOf("子页面内容"));
  });
});
