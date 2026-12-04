/// <reference lib="dom" />

/**
 * EmailOtpButton 测试。
 *
 * - signIn 视图：链接到 emailOtp 路径，文案 "Continue with Email Code"
 * - emailOtp 视图 + 密码登录开启：链接回 signIn（Lock 图标）
 * - emailOtp 视图 + 密码登录关闭：不渲染（无处可切换）
 * - 登录/注册 mutation 进行中：aria-disabled + 阻断点击
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["Password"].join("");

let emailAndPasswordEnabled = true;
let mutating = 0;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    basePaths: { auth: "/auth" },
    emailAndPassword: { enabled: emailAndPasswordEnabled },
    redirectTo: "/dashboard",
    viewPaths: { auth: { signIn: "sign-in" } },
    localization: {
      auth: { continueWith: "Continue with {{provider}}", password: TEST_FIXTURE_1 },
    },
    Link: ({
      children,
      href,
      ...rest
    }: {
      children: React.ReactNode;
      href: string;
      className?: string;
      onClick?: (event: { preventDefault: () => void }) => void;
      "aria-disabled"?: boolean;
      tabIndex?: number;
    }) => React.createElement("a", { href, ...rest }, children),
  }),
  useAuthPlugin: () => ({
    localization: { emailOtp: "Email Code" },
    viewPaths: { auth: { emailOtp: "email-otp" } },
  }),
}));

mock.module("@tanstack/react-query", () => ({ useIsMutating: () => mutating }));

// 动态导入是测试边界要求：mock.module 必须先于被测模块加载注册
const { EmailOtpButton } = await import("./email-otp-button");

function render(props: Parameters<typeof EmailOtpButton>[0] = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(EmailOtpButton, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  emailAndPasswordEnabled = true;
  mutating = 0;
  document.body.innerHTML = "";
});

describe("EmailOtpButton", () => {
  it("signIn 视图：链接到 email-otp 路径", () => {
    const { container, unmount } = render({ view: "signIn" });

    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/auth/email-otp?redirectTo=%2Fdashboard");
    expect(link?.textContent).toContain("Continue with Email Code");
    expect(link?.querySelector(".lucide-key-round")).not.toBeNull();

    unmount();
  });

  it("emailOtp 视图 + 密码登录开启：切回 signIn", () => {
    const { container, unmount } = render({ view: "emailOtp" });

    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/auth/sign-in?redirectTo=%2Fdashboard");
    expect(link?.textContent).toContain("Continue with Password");
    expect(link?.querySelector(".lucide-lock")).not.toBeNull();

    unmount();
  });

  it("emailOtp 视图 + 密码登录关闭：不渲染", () => {
    emailAndPasswordEnabled = false;
    const { container, unmount } = render({ view: "emailOtp" });

    expect(container.querySelector("a")).toBeNull();

    unmount();
  });

  it("mutation 进行中：aria-disabled 并阻止默认跳转", () => {
    mutating = 1;
    const { container, unmount } = render({ view: "signIn" });

    const link = container.querySelector("a");
    expect(link?.getAttribute("aria-disabled")).toBe("true");
    expect(link?.getAttribute("tabindex")).toBe("-1");

    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      link?.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);

    unmount();
  });
});
