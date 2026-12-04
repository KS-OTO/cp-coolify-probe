/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为访问者，访问不存在的路由时应看到 404 页面，
 * 包含 shadcn 404 状态标识、提示文案和"返回首页"按钮。
 */
import { describe, it, expect, mock, afterEach } from "bun:test";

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

mock.module("@/lib/auth/client", () => ({
  authClient: { id: "auth-client-stub" },
}));

// PublicHeader 内官方 UserButton 需要的 Auth 上下文（未登录态）
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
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
    navigate: () => {},
  }),
  useSession: () => ({ data: null, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: () => ({ isPending: false }),
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({}),
}));

mock.module("next-intlayer", () => {
  // layout 字典由 PublicHeader/PublicFooter 消费（含 .replace 插值），需返回真实三语内容
  const layoutContent = require("@/app/[locale]/layout.content").default;
  const zhCN = layoutContent.content.translation["zh-CN"];
  const notFoundContent = require("@/app/not-found.content").default;
  const notFoundZhCN = notFoundContent.content.translation["zh-CN"];
  return {
    useIntlayer: (key: string) => (key === "layout" ? zhCN : key === "not-found" ? notFoundZhCN : {}),
    useLocale: () => ({
      locale: "zh-CN",
      availableLocales: ["zh-CN", "zh-HK", "en"],
      setLocale: () => {},
    }),
  };
});

mock.module("@/lib/auth/client", () => ({
  authClient: { id: "auth-client-stub" },
}));

import NotFoundPage from "./not-found";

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
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

describe("NotFoundPage（404 页面 P04）", () => {
  it("应渲染而不崩溃", () => {
    const { container, unmount } = renderComponent(React.createElement(NotFoundPage));
    expect(container).not.toBeNull();
    unmount();
  });

  it("应包裹在 PublicLayout 中", () => {
    const { container, unmount } = renderComponent(React.createElement(NotFoundPage));
    expect(container.querySelector("header")).not.toBeNull();
    expect(container.querySelector("main")).not.toBeNull();
    expect(container.querySelector("footer")).not.toBeNull();
    unmount();
  });

  it("渲染状态 Badge 与超大装饰 404（aria-hidden）", () => {
    const { container, unmount } = renderComponent(React.createElement(NotFoundPage));
    // 状态标签（新字典字段）
    expect(container.textContent).toContain("错误 404");
    // 装饰 404 aria-hidden（读屏不重复播报；网格 div 亦 aria-hidden，需按文本定位）
    const decor = Array.from(container.querySelectorAll('[aria-hidden="true"]')).find(
      (el) => el.textContent?.trim() === "404",
    );
    expect(decor).not.toBeNull();
    unmount();
  });

  it("渲染用户可读标题（不再以状态码作 h1）", () => {
    const { container, unmount } = renderComponent(React.createElement(NotFoundPage));
    const h1 = container.querySelector("h1");
    expect(h1?.textContent).toContain("找不到这个页面");
    unmount();
  });

  it("渲染主次操作链接（Button asChild + Link，无 a 内嵌 button）", () => {
    const { container, unmount } = renderComponent(React.createElement(NotFoundPage));
    expect(container.textContent).toContain("返回首页");
    expect(container.textContent).toContain("前往控制台");
    expect(container.querySelector("a[data-slot='button']")).not.toBeNull();
    expect(container.querySelector("a button")).toBeNull();
    unmount();
  });
});
