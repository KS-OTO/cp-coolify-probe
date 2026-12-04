/// <reference lib="dom" />

/**
 * ResetPasswordOtp 测试。
 *
 * - 有 pending 邮箱（忘记密码步骤写入 sessionStorage）：渲染验证码 + 新密码，
 *   不渲染邮箱输入，标题下方显示目标邮箱
 * - 无 pending 邮箱（换标签页/直接进入）：补渲染邮箱输入
 * - 提交 → `resetPasswordOtp({ email, otp, password })`
 * - 成功 → 清理 sessionStorage + 提示 + 导航到登录页
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/auth/reset-password" });
} catch {
  /* 已注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 注册后加载
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as emailOtpHooks from "@better-auth-ui/react/plugins/email-otp";

const TEST_FIXTURE_1 = ["两次输入不一致"].join("");
const TEST_FIXTURE_2 = ["该密码已泄露"].join("");

const mockResetPasswordOtp = mock(async (_input: unknown) => ({}));
const mockNavigate = mock((_args: unknown) => {});
const mockToastSuccess = mock((_message: string) => {});

let resetPending = false;
let capturedOptions: { onError?: (error: unknown) => void; onSuccess?: () => void } = {};

mock.module("@better-auth-ui/react/plugins/email-otp", () => ({
  ...emailOtpHooks,
  useResetPasswordOtp: (_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutateAsync: mockResetPasswordOtp, mutate: mockResetPasswordOtp, isPending: resetPending };
  },
}));

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mock(() => {}) } }));

// OtpField 桩：受控单输入，回灌 onChange/onComplete（真实 InputOTP 在 happy-dom 下无法逐格输入）
mock.module("../otp-field", () => ({
  OtpField: (props: {
    label: string;
    length: number;
    name?: string;
    value: string;
    onChange: (value: string) => void;
    onComplete?: (value: string) => void;
    disabled?: boolean;
    className?: string | undefined;
  }) =>
    React.createElement(
      "div",
      { "data-testid": "otp-field" },
      React.createElement("input", {
        "data-testid": "otp-field-input",
        name: props.name,
        value: props.value,
        disabled: props.disabled,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
          const next = event.target.value.replace(/\D/g, "");
          props.onChange(next);
          if (next.length === props.length) props.onComplete?.(next);
        },
      }),
    ),
}));

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      confirmPassword: false,
    },
    localization: {
      auth: {
        resetPassword: "重置密码",
        newPassword: "新密码",
        newPasswordPlaceholder: "输入新密码",
        confirmPassword: "确认密码",
        confirmPasswordPlaceholder: "再次输入",
        passwordsDoNotMatch: TEST_FIXTURE_1,
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "必填",
        invalidEmail: "无效邮箱",
        tooLong: "最多 {{max}} 位",
        tooShort: "至少 {{min}} 位",
        rememberYourPassword: "记得密码?",
        signIn: "登录",
        passwordCompromised: TEST_FIXTURE_2,
        passwordResetSuccess: "密码已重置",
        showPassword: "显示密码",
        hidePassword: "隐藏密码",
      },
    },
    navigate: mockNavigate,
    plugins: [],
    redirectTo: "/dashboard",
    viewPaths: { auth: { signIn: "sign-in" } },
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string; className?: string }) =>
      React.createElement("a", { href, ...rest }, children),
  }),
  useAuthPlugin: () => ({
    localization: {
      code: "验证码",
      codeSentTo: "验证码已发送至 {{email}}",
      codeLengthMismatch: "请输入 {{length}} 位验证码",
    },
    otpLength: 6,
  }),
}));

// 动态导入是测试边界要求：mock.module 必须先于被测模块加载注册
const { ResetPasswordOtp } = await import("./reset-password-otp");

const STORAGE_KEY = "better-auth-ui.reset-password-otp";

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ResetPasswordOtp, {}));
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

/** 等待 effect / 状态更新落定（act 会排空微任务队列，无需真实延时） */
function settle(): Promise<void> {
  return act(async () => {});
}

beforeEach(() => {
  mockResetPasswordOtp.mockClear();
  mockNavigate.mockClear();
  mockToastSuccess.mockClear();
  resetPending = false;
  capturedOptions = {};
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("ResetPasswordOtp", () => {
  it("有待重置邮箱：渲染验证码与新密码，不渲染邮箱输入", async () => {
    sessionStorage.setItem(STORAGE_KEY, "a@b.com");
    const { container, unmount } = render();
    await settle();

    expect(container.textContent).toContain("重置密码");
    expect(container.textContent).toContain("验证码已发送至");
    expect(container.textContent).toContain("a@b.com");
    expect(container.querySelector('[data-testid="otp-field-input"]')).not.toBeNull();
    expect(container.querySelector('input[name="email"]')).toBeNull();

    unmount();
  });

  it("无待重置邮箱（换标签页）：补渲染邮箱输入", async () => {
    const { container, unmount } = render();
    await settle();

    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="otp-field-input"]')).not.toBeNull();

    unmount();
  });

  it("提交 → resetPasswordOtp 携带 email/otp/password", async () => {
    sessionStorage.setItem(STORAGE_KEY, "a@b.com");
    const { container, unmount } = render();
    await settle();

    const codeInput = container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;

    setInputValue(codeInput, "123456");
    setInputValue(passwordInput, "Str0ngPassw0rd!");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockResetPasswordOtp).toHaveBeenCalled();
    const arg = mockResetPasswordOtp.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.email).toBe("a@b.com");
    expect(arg.otp).toBe("123456");
    expect(arg.password).toBe("Str0ngPassw0rd!");

    unmount();
  });

  it("重置成功 → 清理 sessionStorage、提示并导航到登录页", async () => {
    sessionStorage.setItem(STORAGE_KEY, "a@b.com");
    const { unmount } = render();
    await settle();

    act(() => {
      capturedOptions.onSuccess?.();
    });

    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(mockToastSuccess).toHaveBeenCalledWith("密码已重置");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });

    unmount();
  });

  it("提交中禁用提交按钮", async () => {
    resetPending = true;
    sessionStorage.setItem(STORAGE_KEY, "a@b.com");
    const { container, unmount } = render();
    await settle();

    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    unmount();
  });
});
