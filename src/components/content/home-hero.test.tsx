/// <reference lib="dom" />

/**
 * 用户故事：作为访客，公开首页内容区应展示产品特性，
 * 认证 CTA 按会话状态跳转（未登录注册/已登录工作台），次级 CTA 跳登录。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

mock.module("server-only", () => ({}));

/** 可变会话：驱动登录/未登录两态 CTA */
let sessionUser: { id: string; name: string } | null = null;
mock.module("@better-auth-ui/react", () => ({
  useSession: () => ({ data: sessionUser ? { user: sessionUser } : null }),
}));
mock.module("@/lib/auth/client", () => ({
  authClient: { id: "auth-client-stub" },
}));

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_target, key) => `#${String(key)}`,
      },
    ),
}));
mock.module("intlayer", () => ({
  getLocalizedUrl: (p: string, l: string) => `/${l}${p}`,
}));
const mockPush = mock((_href: string) => {});
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { HomeHero } from "./home-hero";

function renderHero() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(HomeHero)));
  return {
    container,
    unmount: () => act(() => root.unmount()),
  };
}

/** 点击包含指定文案的按钮 */
function clickButton(container: HTMLElement, text: string) {
  const button = [...container.querySelectorAll("button")].find((entry) => entry.textContent?.includes(text));
  expect(button, `应存在「${text}」按钮`).toBeDefined();
  act(() => button!.click());
}

beforeEach(() => {
  sessionUser = null;
  mockPush.mockClear();
});

describe("HomeHero（公开首页内容区）", () => {
  it("渲染标题、描述与四个特性卡", () => {
    const { container, unmount } = renderHero();

    expect(container.querySelector("h1")?.textContent).toBe("#title");
    expect(container.textContent).toContain("#description");
    expect(container.textContent).toContain("#featureI18n");
    expect(container.textContent).toContain("#featureBun");
    expect(container.textContent).toContain("#featureAuth");
    expect(container.textContent).toContain("#featureApi");
    expect(container.querySelectorAll('[data-slot="card"]').length).toBe(4);

    unmount();
  });

  it("未登录点击主 CTA 跳转注册页", () => {
    const { container, unmount } = renderHero();

    clickButton(container, "#ctaPrimary");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/auth/sign-up");

    unmount();
  });

  it("已登录点击主 CTA 跳转工作台", () => {
    sessionUser = { id: "u1", name: "张三" };
    const { container, unmount } = renderHero();

    clickButton(container, "#ctaPrimary");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/dashboard");

    unmount();
  });

  it("次级 CTA 跳转登录页", () => {
    const { container, unmount } = renderHero();

    clickButton(container, "#ctaSecondary");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/auth/sign-in");

    unmount();
  });
});
