/// <reference lib="dom" />

/**
 * EmailOtp（邮箱验证码登录视图）测试。
 *
 * - 初始：标题 + 邮箱输入 + 「Send code」提交按钮
 * - 提交邮箱 → `sendVerificationOtp({ email, type: "sign-in", fetchOptions })`
 * - 发送成功 → 切换到验证码步骤（6 格 + 重发 + 换邮箱），不再显示邮箱输入
 * - 「使用其它邮箱」→ 回到邮箱步骤
 * - 登录 mutation 成功 → 走统一登录续接（two-factor / redirectTo）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/auth/email-otp" });
} catch {
  /* 已注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 注册后加载
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as emailOtpHooks from "@better-auth-ui/react/plugins/email-otp";

const mockSendVerificationOtp = mock(async (_input: unknown) => ({}));
const mockSignInEmailOtp = mock(async (_input: unknown) => ({}));
const mockNavigate = mock((_args: unknown) => {});

let sendOptions: {
  onSuccess?: () => void;
  onError?: () => void;
} = {};
let signInOptions: {
  onSuccess?: (data: unknown) => void;
  onError?: () => void;
} = {};
let sendPending = false;
let signInPending = false;

mock.module("@better-auth-ui/react/plugins/email-otp", () => ({
  ...emailOtpHooks,
  useSendVerificationOtp: (_client: unknown, options?: typeof sendOptions) => {
    sendOptions = options ?? {};
    return { mutateAsync: mockSendVerificationOtp, isPending: sendPending };
  },
  useSignInEmailOtp: (_client: unknown, options?: typeof signInOptions) => {
    signInOptions = options ?? {};
    return { mutateAsync: mockSignInEmailOtp, isPending: signInPending };
  },
}));

mock.module("@tanstack/react-query", () => ({ useIsMutating: () => 0 }));

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    emailAndPassword: { enabled: true },
    localization: {
      errors: { generic: "出错了" },
      auth: {
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "必填",
        invalidEmail: "无效邮箱",
        signIn: "登录",
        signUp: "注册",
        password: "密码",
        continueWith: "使用 {{provider}} 继续",
        or: "或",
        resend: "重发",
        resendIn: "{{seconds}} 秒后重发",
        needToCreateAnAccount: "还没有账户？",
      },
      settings: {
        reauthenticationTitle: "请重新登录",
        reauthenticationDescription: "会话已过期",
      },
    },
    navigate: mockNavigate,
    plugins: [],
    redirectTo: "/dashboard",
    socialProviders: [],
    viewPaths: { auth: { signIn: "sign-in", signUp: "sign-up" } },
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string; className?: string }) =>
      React.createElement("a", { href, ...rest }, children),
  }),
  useAuthPlugin: () => ({
    localization: {
      emailOtp: "邮箱验证码",
      sendCode: "发送验证码",
      code: "验证码",
      verifyCode: "验证验证码",
      codeSentTo: "验证码已发送至 {{email}}",
      codeLengthMismatch: "请输入 {{length}} 位验证码",
      useDifferentEmail: "使用其它邮箱",
      codeSent: "验证码已发送",
      emailVerified: "邮箱已验证",
      confirmCurrentEmail: "确认当前邮箱",
      confirmNewEmail: "确认新邮箱",
      confirmEmailDescription: "输入发送至 {{email}} 的验证码",
    },
    otpLength: 6,
  }),
  useFetchOptions: () => ({
    fetchOptions: { headers: { "x-test": "1" } },
    resetCaptcha: mock(() => {}),
    resetFetchOptions: mock(() => {}),
  }),
}));

// 动态导入是测试边界要求：mock.module 必须先于被测模块加载注册
const { EmailOtp } = await import("./email-otp");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(EmailOtp, {}));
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

async function submitForm(container: HTMLElement) {
  const form = container.querySelector("form");
  await act(async () => {
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  mockSendVerificationOtp.mockClear();
  mockSignInEmailOtp.mockClear();
  mockNavigate.mockClear();
  sendOptions = {};
  signInOptions = {};
  sendPending = false;
  signInPending = false;
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("EmailOtp", () => {
  it("初始渲染：标题、邮箱输入与「发送验证码」按钮", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("登录");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("发送验证码");

    unmount();
  });

  it("提交邮箱 → sendVerificationOtp({ email, type: sign-in, fetchOptions })", async () => {
    const { container, unmount } = render();

    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement;
    setInputValue(emailInput, "a@b.com");
    await submitForm(container);

    expect(mockSendVerificationOtp).toHaveBeenCalledTimes(1);
    const arg = mockSendVerificationOtp.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.email).toBe("a@b.com");
    expect(arg.type).toBe("sign-in");
    expect(arg.fetchOptions).toEqual({ headers: { "x-test": "1" } });

    unmount();
  });

  it("发送成功 → 切到验证码步骤（6 格、重发、换邮箱），隐藏邮箱输入", () => {
    const { container, unmount } = render();

    act(() => {
      sendOptions.onSuccess?.();
    });

    expect(container.textContent).toContain("验证码已发送至");
    expect(container.textContent).toContain("验证验证码");
    expect(container.textContent).toContain("重发");
    expect(container.querySelector('input[name="email"]')).toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("验证验证码");

    unmount();
  });

  it("「使用其它邮箱」→ 回到邮箱步骤", () => {
    const { container, unmount } = render();

    act(() => {
      sendOptions.onSuccess?.();
    });

    const back = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("使用其它邮箱"),
    );
    act(() => {
      back?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(container.querySelector('input[name="email"]')).not.toBeNull();

    unmount();
  });

  it("登录成功 → 走统一登录续接（导航到 redirectTo）", async () => {
    const { unmount } = render();

    await act(async () => {
      signInOptions.onSuccess?.({ session: { id: "s1" } });
    });

    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });

    unmount();
  });

  it("发送中禁用提交按钮", () => {
    sendPending = true;
    const { container, unmount } = render();

    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    unmount();
  });
});
