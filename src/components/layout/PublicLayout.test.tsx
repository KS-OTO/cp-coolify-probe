/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为访问者，我需要公共页面有一个统一的布局框架，
 * 包含顶部导航栏（Logo + 语言切换 + 用户区）、居中内容区和底部版权栏。
 * v2.2：用户区由官方 UserButton 承担（会话自取），isAuthenticated/
 * userName/userAvatar props 已移除。
 */
import { afterEach, beforeEach, describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

const mockPush = mock(() => {});
const mockUseLocale = mock(() => ({}));
const mockUseIntlayer = mock(() => ({}));
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockUseSetActiveSession = mock(() => ({}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

mock.module("next-intlayer", () => {
  const layoutContent = require("@/app/[locale]/layout.content").default;
  return {
    useLocale: mockUseLocale,
    useIntlayer: (key: string) => (key === "layout" ? layoutContent.content.translation["zh-CN"] : {}),
  };
});

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: mockUseSetActiveSession,
}));

mock.module("@/components/auth/use-is-hydrated", () => ({
  useIsHydrated: () => true,
}));

import PublicLayout from "./PublicLayout";

const AUTH_CONTEXT = {
  authClient: { id: "auth-client-stub" },
  basePaths: { auth: "/auth", settings: "/dashboard/settings" },
  viewPaths: {
    auth: {
      redirect: "redirect",
      signIn: "sign-in",
      signUp: "sign-up",
      forgotPassword: "forgot-password",
      resetPassword: "reset-password",
      resetLinkSent: "reset-link-sent",
      signOut: "sign-out",
      verifyEmail: "verify-email",
    },
    settings: { account: "account", security: "security" },
  },
  localization: {
    auth: { account: "账户", signIn: "登录", signUp: "注册", signOut: "退出登录" },
    settings: { settings: "设置", account: "账户", security: "安全" },
  },
  plugins: [],
  navigate: ({ to }: { to: string }) => mockPush(to),
};

const SESSION = {
  user: {
    id: "u1",
    name: "李四",
    email: "li@example.com",
    emailVerified: true,
    image: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
};

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  mockPush.mockReset();
  mockUseLocale.mockReset();
  mockUseLocale.mockReturnValue({
    locale: "zh-CN",
    availableLocales: ["zh-CN", "zh-HK", "en"],
    setLocale: mock(() => {}),
  });
  mockUseIntlayer.mockReset();
  mockUseIntlayer.mockReturnValue({});
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(AUTH_CONTEXT);
  mockUseSession.mockReset();
  mockUseSession.mockReturnValue({ data: SESSION, isPending: false });
  mockUseSetActiveSession.mockReset();
  mockUseSetActiveSession.mockReturnValue({ isPending: false });
});

describe("PublicLayout（公共页面布局组件）", () => {
  it("应渲染而不崩溃", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    expect(container.querySelector(".flex.min-h-dvh")).not.toBeNull();
    unmount();
  });

  it("应渲染 Header（顶部导航）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    expect(container.querySelector("header")).not.toBeNull();
    unmount();
  });

  it("应渲染 Footer（底部版权）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    expect(container.querySelector("footer")).not.toBeNull();
    unmount();
  });

  it("应渲染 Content（内容区）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    expect(container.querySelector("main")).not.toBeNull();
    unmount();
  });

  it("Content 区为纵向堆叠容器（#123 回归：多子元素——公告条/轮播/Hero——必须上下排列而非同行）", () => {
    // happy-dom 无布局引擎，flex-direction 契约以容器类名钉死：
    // 缺 flex-col 时 main 为水平 flex 行，首页公告条与 Hero 并排（#123 线上表现）
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    const main = container.querySelector("main");
    expect(main?.className).toContain("flex-col");
    unmount();
  });

  it("children 应在 Content 区内正确渲染", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", { "data-testid": "child" }, "子内容")),
    );
    expect(container.querySelector('[data-testid="child"]')?.textContent).toBe("子内容");
    unmount();
  });

  it("已登录时应显示用户名称（UserButton 自取会话）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    expect(container.textContent).toContain("李四");
    unmount();
  });

  it("Footer 应包含当前年份", () => {
    const { container, unmount } = renderComponent(
      React.createElement(PublicLayout, null, React.createElement("div", null, "内容")),
    );
    const year = String(new Date().getFullYear());
    expect(container.textContent).toContain(year);
    unmount();
  });
});
