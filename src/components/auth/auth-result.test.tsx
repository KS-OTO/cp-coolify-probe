/// <reference lib="dom" />

/**
 * AuthResult 测试（AuthCallback / AuthError）。
 *
 * - 从 window.location.search 解析回调结果（成功 / 取消 / 过期链接等）
 * - 标题与描述来自官方本地化回调文案，图标按 intent 区分
 * - 操作按钮按 result.action 计算目标路径并调用 navigate
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { defaultAuthLocale } from "@better-auth-ui/core";
import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

const localization = defaultAuthLocale.localization;

const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  // 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
  ...realAuthUi,
  useAuth: mockUseAuth,
}));

const { AuthCallback, AuthError } = await import("./auth-result");

function render(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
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

function setSearch(search: string) {
  window.history.replaceState({}, "", `/${search}`);
}

beforeEach(() => {
  setSearch("");
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    viewPaths: {
      auth: {
        signIn: "sign-in",
        signUp: "sign-up",
        verifyEmail: "verify-email",
        forgotPassword: "forgot-password",
      },
      settings: { security: "security" },
    },
    localization,
    navigate: mockNavigate,
  });
});

describe("AuthCallback", () => {
  it("无错误参数 → 成功标题/描述与成功图标", () => {
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.callbackGenericSuccessTitle);
    expect(container.textContent).toContain(localization.auth.callbackGenericSuccessDescription);
    expect(container.querySelector(".lucide-circle-check")).not.toBeNull();
    unmount();
  });

  it("默认操作 → 按钮为「登录」并导航到登录页", () => {
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.signIn);
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });
    unmount();
  });

  it("?error=access_denied → 取消文案与警告图标", () => {
    setSearch("?error=access_denied");
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.callbackCancelledTitle);
    expect(container.textContent).toContain(localization.auth.callbackCancelledDescription);
    expect(container.querySelector(".lucide-triangle-alert")).not.toBeNull();
    unmount();
  });

  it("?error=signup_disabled → 注册不可用文案（危险图标）", () => {
    setSearch("?error=signup_disabled");
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.callbackSignupDisabledTitle);
    expect(container.querySelector(".lucide-circle-x")).not.toBeNull();
    unmount();
  });

  it("?redirectTo=/dashboard → 「继续」导航到该站内路径", () => {
    setSearch("?redirectTo=/dashboard");
    const { container, unmount } = render(React.createElement(AuthCallback));
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });
    unmount();
  });

  it("?error=account_not_linked → 操作按钮导航到账户安全设置", () => {
    setSearch("?error=account_not_linked");
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.callbackAccountLinkConflictTitle);
    expect(container.textContent).toContain(localization.auth.callbackViewAccountSettings);
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard/settings/security" });
    unmount();
  });

  it("?error=email_not_verified → 操作按钮导航到验证邮箱页", () => {
    setSearch("?error=email_not_verified");
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.callbackEmailNotVerifiedTitle);
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/verify-email" });
    unmount();
  });

  it("?error=invalid_token → 过期链接文案，操作按钮回到登录页", () => {
    setSearch("?error=invalid_token");
    const { container, unmount } = render(React.createElement(AuthCallback));
    expect(container.textContent).toContain(localization.auth.callbackExpiredLinkTitle);
    expect(container.textContent).toContain(localization.auth.signIn);
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });
    unmount();
  });
});

describe("AuthError", () => {
  it("无参数 → 失败提示（fallbackIntent=danger）", () => {
    const { container, unmount } = render(React.createElement(AuthError));
    expect(container.textContent).toContain(localization.auth.callbackGenericErrorTitle);
    expect(container.textContent).toContain(localization.auth.callbackGenericErrorDescription);
    expect(container.querySelector(".lucide-circle-x")).not.toBeNull();
    unmount();
  });

  it("无参数时操作按钮 → 登录页", () => {
    const { container, unmount } = render(React.createElement(AuthError));
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });
    unmount();
  });

  it("自定义 className 透传到卡片", () => {
    const { container, unmount } = render(React.createElement(AuthError, { className: "custom-result" }));
    expect(container.querySelector('[data-slot="card"]')?.className).toContain("custom-result");
    unmount();
  });
});
