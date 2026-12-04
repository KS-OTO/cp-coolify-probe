/// <reference lib="dom" />

/**
 * ForgotPasswordOtp 测试。
 *
 * - 渲染标题/邮箱输入/「发送验证码」按钮/返回登录链接
 * - 提交 → `requestPasswordResetOtp({ email, fetchOptions })`
 * - onSuccess → sessionStorage 存邮箱 + 导航到 reset-password
 * - onError → resetFetchOptions
 * - isPending 禁用提交按钮；captcha 插件渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/auth/forgot-password" });
} catch {
  /* 已注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 注册后加载
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as emailOtpHooks from "@better-auth-ui/react/plugins/email-otp";

const mockRequestPasswordReset = mock(async (_input: unknown) => ({}));
const mockNavigate = mock((_args: unknown) => {});
const mockResetFetchOptions = mock(() => {});

let requestPending = false;
let capturedOptions: {
  onError?: () => void;
  onSuccess?: (data: unknown, vars: { email: string }) => void;
} = {};

mock.module("@better-auth-ui/react/plugins/email-otp", () => ({
  ...emailOtpHooks,
  useRequestPasswordResetOtp: (_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutateAsync: mockRequestPasswordReset, mutate: mockRequestPasswordReset, isPending: requestPending };
  },
}));

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    localization: {
      errors: { generic: "出错了" },
      auth: {
        forgotPassword: "忘记密码",
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "必填",
        invalidEmail: "无效邮箱",
        rememberYourPassword: "记得密码?",
        signIn: "登录",
      },
    },
    navigate: mockNavigate,
    plugins: [],
    redirectTo: "/dashboard",
    viewPaths: {
      auth: { signIn: "sign-in", resetPassword: "reset-password" },
    },
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string; className?: string }) =>
      React.createElement("a", { href, ...rest }, children),
  }),
  useAuthPlugin: () => ({ localization: { sendCode: "发送验证码" } }),
  useFetchOptions: () => ({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
    resetCaptcha: mock(() => {}),
  }),
}));

// 动态导入是测试边界要求：mock.module 必须先于被测模块加载注册
const { ForgotPasswordOtp } = await import("./forgot-password-otp");
const { RESET_PASSWORD_OTP_STORAGE_KEY } = await import("./forgot-password-otp");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ForgotPasswordOtp, {}));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  mockRequestPasswordReset.mockClear();
  mockNavigate.mockClear();
  mockResetFetchOptions.mockClear();
  requestPending = false;
  capturedOptions = {};
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("ForgotPasswordOtp", () => {
  it("渲染标题、邮箱输入、发送按钮与返回登录链接", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("忘记密码");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("发送验证码");
    const backToSignIn = container.querySelector("a");
    expect(backToSignIn?.getAttribute("href")).toBe("/auth/sign-in?redirectTo=%2Fdashboard");
    expect(backToSignIn?.textContent).toContain("登录");

    unmount();
  });

  it("提交表单 → requestPasswordResetOtp 携带 email/fetchOptions", async () => {
    const { container, unmount } = render();

    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement;
    setInputValue(emailInput, "a@b.com");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockRequestPasswordReset).toHaveBeenCalledTimes(1);
    const arg = mockRequestPasswordReset.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.email).toBe("a@b.com");
    expect(arg.fetchOptions).toEqual({ headers: { "x-test": "1" } });

    unmount();
  });

  it("onSuccess → sessionStorage 存邮箱并导航到 reset-password", () => {
    const { unmount } = render();

    act(() => {
      capturedOptions.onSuccess?.({}, { email: "a@b.com" });
    });

    expect(sessionStorage.getItem(RESET_PASSWORD_OTP_STORAGE_KEY)).toBe("a@b.com");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/reset-password" });

    unmount();
  });

  it("onError → resetFetchOptions", () => {
    const { unmount } = render();

    act(() => {
      capturedOptions.onError?.();
    });

    expect(mockResetFetchOptions).toHaveBeenCalled();

    unmount();
  });

  it("isPending 时提交按钮禁用", () => {
    requestPending = true;
    const { container, unmount } = render();

    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    unmount();
  });
});
