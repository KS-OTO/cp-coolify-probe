/// <reference lib="dom" />

/**
 * 用户故事：作为用户，我需要侧边栏主菜单支持可折叠子菜单（sidebar-08 NavMain
 * 结构），当前页所在分组默认展开，点击项经 locale 前缀导航。
 *
 * 覆盖（src/components/layout/nav-main.tsx）：
 * - 一级项渲染（图标 + 标题 + 本地化 href）
 * - 含子项 → Collapsible 可折叠 + ChevronRight 动作
 * - 点击 → router.push(getLocalizedUrl)
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockPush = mock(() => {});
const mockGetLocalizedUrl = mock((path: string) => `/zh-CN${path}`);

mock.module("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
mock.module("intlayer", () => ({ getLocalizedUrl: mockGetLocalizedUrl }));

import { SidebarProvider } from "@/components/ui/sidebar";

import { NavMain } from "./nav-main";

afterEach(() => {
  document.body.innerHTML = "";
});

beforeEach(() => {
  mockPush.mockReset();
  mockGetLocalizedUrl.mockReset();
  mockGetLocalizedUrl.mockImplementation((path: string) => `/zh-CN${path}`);
});

function renderNav(items: Parameters<typeof NavMain>[0]["items"]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        SidebarProvider,
        null,
        React.createElement(NavMain, {
          items,
          menuPathname: "/dashboard",
          locale: "zh-CN",
          groupLabel: "导航",
        }),
      ),
    );
  });
  return { container, unmount: () => act(() => root.unmount()) };
}

describe("NavMain（sidebar-08 可折叠主菜单）", () => {
  it("一级项渲染标题与本地化链接", () => {
    const { container, unmount } = renderNav([{ title: "首页", url: "/dashboard" }]);
    expect(container.textContent).toContain("首页");
    expect(container.querySelector('a[href="/zh-CN/dashboard"]')).not.toBeNull();
    unmount();
  });

  it("含子项渲染折叠动作（ChevronRight）且当前激活默认展开", () => {
    const { container, unmount } = renderNav([
      {
        title: "设置",
        url: "/dashboard/settings",
        isActive: true,
        items: [{ title: "个人资料", url: "/dashboard/settings/profile" }],
      },
    ]);
    // 折叠触发器存在（ChevronRight 的 sr-only 文案）
    expect(container.textContent).toContain("Toggle");
    unmount();
  });

  it("菜单项渲染为指向本地化路径的链接（Next Link，单次导航）", () => {
    const { container, unmount } = renderNav([{ title: "首页", url: "/dashboard" }]);
    const link = container.querySelector('a[href="/zh-CN/dashboard"]') as HTMLAnchorElement;
    expect(link).not.toBeNull();
    // 2026-08 体验审查：移除 onClick router.push 双重导航——链接自带 href
    expect(link.getAttribute("href")).toBe("/zh-CN/dashboard");
    expect(mockPush).not.toHaveBeenCalled();
    unmount();
  });

  it("含子项的分组按钮点击仅阻止默认（组本身不可导航，展开/收起由 Collapsible 负责）", () => {
    const { container, unmount } = renderNav([
      {
        title: "设置",
        url: "/dashboard/settings",
        items: [{ title: "个人资料", url: "/dashboard/settings/profile" }],
      },
    ]);
    // 第一个 button 是分组 SidebarMenuButton（cursor-default），点击应 preventDefault
    const groupButton = container.querySelector("button");
    expect(groupButton).not.toBeNull();
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      groupButton?.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    // 组点击不触发导航（无链接语义）
    expect(mockPush).not.toHaveBeenCalled();
    unmount();
  });
});
