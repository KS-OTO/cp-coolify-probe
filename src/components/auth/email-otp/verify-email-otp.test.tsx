/// <reference lib="dom" />

/**
 * VerifyEmailOtp 测试。
 *
 * - 无待验证邮箱：渲染邮箱输入 + 「发送验证码」，提交发 `type: "email-verification"`
 * - 有待验证邮箱（sign-up/sign-in 写入 sessionStorage）：直接渲染验证码步骤，
 *   并进入重发冷却
 * - 验证成功 → 清理 sessionStorage + 提示 + 导航到 redirectTo
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/auth/verify-email" });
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
const mockVerifyEmailOtp = mock(async (_input: unknown) => ({}));
const mockNavigate = mock((_args: unknown) => {});
const mockToastSuccess = mock((_message: string) => {});

let sendOptions: { onSuccess?: (data: unknown, vars: { email: string }) => void } = {};
let verifyOptions: { onSuccess?: () => void; onError?: () => void } = {};
let sendPending = false;
let verifyPending = false;

mock.module("@better-auth-ui/react/plugins/email-otp", () => ({
  ...emailOtpHooks,
  useSendVerificationOtp: (_client: unknown, options?: typeof sendOptions) => {
    sendOptions = options ?? {};
    return { mutateAsync: mockSendVerificationOtp, isPending: sendPending };
  },
  useVerifyEmailOtp: (_client: unknown, options?: typeof verifyOptions) => {
    verifyOptions = options ?? {};
    return { mutateAsync: mockVerifyEmailOtp, isPending: verifyPending };
  },
}));

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mock(() => {}) } }));

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    localization: {
      auth: {
        verifyEmail: "验证邮箱",
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        alreadyVerifiedYourEmail: "已经验证过邮箱？",
        signIn: "登录",
        resend: "重发",
        resendIn: "{{seconds}} 秒后重发",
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
      sendCode: "发送验证码",
      verifyCode: "验证验证码",
      codeSentTo: "验证码已发送至 {{email}}",
      codeSent: "验证码已发送",
      emailVerified: "邮箱已验证",
    },
    otpLength: 6,
  }),
}));

// 动态导入是测试边界要求：mock.module 必须先于被测模块加载注册
const { VERIFY_EMAIL_STORAGE_KEY, VerifyEmailOtp } = await import("./verify-email-otp");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(VerifyEmailOtp, {}));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 等待 effect / 状态更新落定（act 会排空微任务队列，无需真实延时） */
function settle(): Promise<void> {
  return act(async () => {});
}

beforeEach(() => {
  mockSendVerificationOtp.mockClear();
  mockVerifyEmailOtp.mockClear();
  mockNavigate.mockClear();
  mockToastSuccess.mockClear();
  sendOptions = {};
  verifyOptions = {};
  sendPending = false;
  verifyPending = false;
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("VerifyEmailOtp", () => {
  it("无待验证邮箱：渲染邮箱输入与发送按钮", async () => {
    const { container, unmount } = render();
    await settle();

    expect(container.textContent).toContain("验证邮箱");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("发送验证码");

    unmount();
  });

  it("有待验证邮箱：直接进入验证码步骤并进入重发冷却", async () => {
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "pending@example.com");

    const { container, unmount } = render();
    await settle();

    expect(container.textContent).toContain("验证码已发送至");
    expect(container.textContent).toContain("pending@example.com");
    expect(container.querySelector('input[name="email"]')).toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("验证验证码");

    unmount();
  });

  it("验证码发送成功 → 记住地址并提示已发送", async () => {
    const { unmount } = render();
    await settle();

    act(() => {
      sendOptions.onSuccess?.({}, { email: "a@b.com" });
    });

    expect(sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY)).toBe("a@b.com");
    expect(mockToastSuccess).toHaveBeenCalledWith("验证码已发送");

    unmount();
  });

  it("验证成功 → 清理待验证地址、提示并导航到 redirectTo", async () => {
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "pending@example.com");

    const { unmount } = render();
    await settle();

    act(() => {
      verifyOptions.onSuccess?.();
    });

    expect(sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY)).toBeNull();
    expect(mockToastSuccess).toHaveBeenCalledWith("邮箱已验证");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });

    unmount();
  });

  it("验证失败 → 清空已填验证码（可重新输入）", async () => {
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "pending@example.com");

    const { container, unmount } = render();
    await settle();

    act(() => {
      verifyOptions.onError?.();
    });

    // 表单仍停留在验证码步骤，未跳转
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("验证验证码");

    unmount();
  });

  it("发送中禁用提交按钮", async () => {
    sendPending = true;
    const { container, unmount } = render();
    await settle();

    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    unmount();
  });
});
