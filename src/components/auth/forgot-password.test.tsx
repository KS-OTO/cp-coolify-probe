/// <reference lib="dom" />

/**
 * ForgotPassword 测试。
 *
 * - 渲染标题/邮箱输入/提交按钮/返回登录链接
 * - 提交 → useRequestPasswordReset.mutate({ email, redirectTo, fetchOptions })
 * - onSuccess → sessionStorage 存邮箱 + navigate 到 resetLinkSent
 * - onError → resetFetchOptions
 * - isPending 禁用提交按钮；captcha 插件渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockMutate = mock(() => {});
const mockResetFetchOptions = mock(() => {});
const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseFetchOptions = mock(() => ({}));
const mockUseRequestPasswordReset = mock(() => ({ mutate: mockMutate, isPending: false }));

let capturedOptions: {
  onError?: () => void;
  onSuccess?: (data: unknown, vars: { email: string }) => void;
} = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useFetchOptions: mockUseFetchOptions,
  useRequestPasswordReset: mockUseRequestPasswordReset,
}));

const { ForgotPassword } = await import("./forgot-password");

function LinkStub(props: { href: string; className?: string | undefined; children: React.ReactNode }) {
  const href = props.href.startsWith("/") ? props.href : "#";
  // nosemgrep: react-create-element-href-prop 测试桩：href 为固定 fixture 相对路径，非用户输入
  return React.createElement("a", { href, className: props.className }, props.children);
}

function defaultAuth() {
  return {
    authClient: { id: "client" },
    baseURL: "http://localhost:3000",
    basePaths: { auth: "/auth" },
    localization: {
      errors: { generic: "出错了" },
      auth: {
        forgotPassword: "忘记密码",
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "必填",
        invalidEmail: "无效邮箱",
        sendResetLink: "发送重置链接",
        rememberYourPassword: "记得密码?",
        signIn: "登录",
      },
    },
    navigate: mockNavigate,
    plugins: [],
    viewPaths: {
      auth: {
        signIn: "sign-in",
        resetLinkSent: "reset-link-sent",
        resetPassword: "reset-password",
      },
    },
    Link: LinkStub,
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function renderForgotPassword(props?: { className?: string | undefined }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ForgotPassword, props));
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
  mockMutate.mockReset();
  mockResetFetchOptions.mockReset();
  mockNavigate.mockReset();
  mockUseFetchOptions.mockReset();
  mockUseRequestPasswordReset.mockReset();
  capturedOptions = {};
  mockUseRequestPasswordReset.mockImplementation((_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutate: mockMutate, mutateAsync: mockMutate, isPending: false };
  });
  mockUseFetchOptions.mockReturnValue({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
  });
  mockUseAuth.mockReturnValue(defaultAuth());
  sessionStorage.clear();
});

describe("ForgotPassword", () => {
  it("渲染标题、邮箱输入、提交按钮与返回登录链接", () => {
    const { container, unmount } = renderForgotPassword();
    expect(container.textContent).toContain("忘记密码");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.textContent).toContain("发送重置链接");
    expect(container.querySelector('a[href="/auth/sign-in"]')?.textContent).toContain("登录");
    unmount();
  });

  it("提交表单 → mutate 携带 email/redirectTo/fetchOptions", async () => {
    const { container, unmount } = renderForgotPassword();
    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement;
    setInputValue(emailInput, "a@b.com");
    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const arg = mockMutate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.email).toBe("a@b.com");
    expect(arg.redirectTo).toBe("http://localhost:3000/auth/reset-password");
    expect(arg.fetchOptions).toEqual({ headers: { "x-test": "1" } });
    unmount();
  });

  it("onSuccess → sessionStorage 存邮箱并导航到 resetLinkSent", () => {
    const { unmount } = renderForgotPassword();
    act(() => {
      capturedOptions.onSuccess?.({}, { email: "a@b.com" });
    });
    expect(sessionStorage.getItem("better-auth-ui.reset-link-sent")).toBe("a@b.com");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/reset-link-sent" });
    unmount();
  });

  it("onError → resetFetchOptions", () => {
    const { unmount } = renderForgotPassword();
    act(() => {
      capturedOptions.onError?.();
    });
    expect(mockResetFetchOptions).toHaveBeenCalled();
    unmount();
  });

  it("isPending 时提交按钮禁用", () => {
    mockUseRequestPasswordReset.mockReturnValue({ mutate: mockMutate, mutateAsync: mockMutate, isPending: true });
    const { container, unmount } = renderForgotPassword();
    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    unmount();
  });

  it("captcha 插件渲染验证码组件", () => {
    const Captcha = () => React.createElement("div", { "data-testid": "captcha" });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "turnstile", captchaComponent: React.createElement(Captcha) }],
    });
    const { container, unmount } = renderForgotPassword();
    expect(container.querySelector('[data-testid="captcha"]')).not.toBeNull();
    unmount();
  });
});
