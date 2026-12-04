/// <reference lib="dom" />

/**
 * ChangeEmailOtp 测试。
 *
 * - 无 `verifyCurrentEmail`：两步——输入新邮箱 → 直接请求改邮码 → 输码提交
 * - `verifyCurrentEmail`：三步——先向当前邮箱发码确认，再请求新邮箱码，再提交
 * - 改邮成功 → 提示并回到初始步骤
 * - 会话未就绪 → 提交按钮禁用
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/dashboard/settings" });
} catch {
  /* 已注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 注册后加载
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as emailOtpHooks from "@better-auth-ui/react/plugins/email-otp";

const mockSendVerificationOtp = mock(async (_input: unknown, _options?: { onSuccess?: () => void }) => ({}));
const mockRequestEmailChangeOtp = mock(async (_input: unknown) => ({}));
const mockChangeEmailOtp = mock(async (_input: unknown) => ({}));
const mockToastSuccess = mock((_message: string) => {});

let verifyCurrentEmail = false;
let sessionValue: { user: { email: string } } | undefined = { user: { email: "old@example.com" } };
let requestOptions: {
  onSuccess?: (data: unknown, vars: { newEmail: string }) => void;
  onError?: () => void;
} = {};
let changeOptions: { onSuccess?: () => void; onError?: () => void } = {};

mock.module("@better-auth-ui/react/plugins/email-otp", () => ({
  ...emailOtpHooks,
  useSendVerificationOtp: () => ({ mutateAsync: mockSendVerificationOtp, isPending: false }),
  useRequestEmailChangeOtp: (_client: unknown, options?: typeof requestOptions) => {
    requestOptions = options ?? {};
    return { mutateAsync: mockRequestEmailChangeOtp, isPending: false };
  },
  useChangeEmailOtp: (_client: unknown, options?: typeof changeOptions) => {
    changeOptions = options ?? {};
    return { mutateAsync: mockChangeEmailOtp, isPending: false };
  },
}));

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mock(() => {}) } }));

// OtpField 桩：受控单输入，回灌 onChange/onComplete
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
      { "data-testid": "otp-field", "data-label": props.label },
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
    localization: {
      auth: { email: "邮箱", emailPlaceholder: "you@example.com" },
      settings: {
        changeEmail: "修改邮箱",
        changeEmailSuccess: "邮箱已更新",
        cancel: "取消",
        updateEmail: "更新邮箱",
      },
    },
  }),
  useAuthPlugin: () => ({
    localization: {
      confirmCurrentEmail: "确认当前邮箱",
      confirmNewEmail: "确认新邮箱",
      confirmEmailDescription: "输入发送至 {{email}} 的验证码",
      verifyCode: "验证验证码",
    },
    otpLength: 6,
    verifyCurrentEmail,
  }),
  useSession: () => ({ data: sessionValue }),
}));

// 动态导入是测试边界要求：mock.module 必须先于被测模块加载注册
const { ChangeEmailOtp } = await import("./change-email-otp");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ChangeEmailOtp, {}));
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

async function submit(container: HTMLElement) {
  await act(async () => {
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  mockSendVerificationOtp.mockClear();
  mockRequestEmailChangeOtp.mockClear();
  mockChangeEmailOtp.mockClear();
  mockToastSuccess.mockClear();
  verifyCurrentEmail = false;
  sessionValue = { user: { email: "old@example.com" } };
  requestOptions = {};
  changeOptions = {};
  document.body.innerHTML = "";
});

describe("ChangeEmailOtp", () => {
  it("初始步骤：邮箱输入框预填当前邮箱", async () => {
    const { container, unmount } = render();
    await settle();

    expect(container.textContent).toContain("修改邮箱");
    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement;
    expect(emailInput.value).toBe("old@example.com");
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("更新邮箱");

    unmount();
  });

  it("提交新邮箱（不确认当前邮箱）→ 直接请求改邮码", async () => {
    const { container, unmount } = render();
    await settle();

    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "new@example.com");
    await submit(container);

    expect(mockRequestEmailChangeOtp).toHaveBeenCalledWith({ newEmail: "new@example.com" });
    expect(mockSendVerificationOtp).not.toHaveBeenCalled();

    unmount();
  });

  it("请求成功 → 进入「确认新邮箱」输码步骤", async () => {
    const { container, unmount } = render();
    await settle();

    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "new@example.com");
    await submit(container);

    act(() => {
      requestOptions.onSuccess?.({}, { newEmail: "new@example.com" });
    });

    expect(container.textContent).toContain("输入发送至 new@example.com 的验证码");
    expect(container.querySelector('[data-testid="otp-field"]')?.getAttribute("data-label")).toBe("确认新邮箱");

    unmount();
  });

  it("新邮箱步骤提交验证码 → changeEmailOtp({ newEmail, otp })", async () => {
    const { container, unmount } = render();
    await settle();

    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "new@example.com");
    await submit(container);
    act(() => {
      requestOptions.onSuccess?.({}, { newEmail: "new@example.com" });
    });

    setInputValue(container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement, "654321");
    await submit(container);

    expect(mockChangeEmailOtp).toHaveBeenCalledWith({ newEmail: "new@example.com", otp: "654321" });

    unmount();
  });

  it("verifyCurrentEmail：先向当前邮箱发码，再确认当前邮箱，再请求改邮码", async () => {
    verifyCurrentEmail = true;
    const { container, unmount } = render();
    await settle();

    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "new@example.com");
    await submit(container);

    expect(mockSendVerificationOtp).toHaveBeenCalledTimes(1);
    expect(mockSendVerificationOtp.mock.calls[0]?.[0]).toEqual({
      email: "old@example.com",
      type: "change-email",
    });
    expect(mockRequestEmailChangeOtp).not.toHaveBeenCalled();

    // 当前邮箱发码成功 → 「确认当前邮箱」步骤
    await act(async () => {
      mockSendVerificationOtp.mock.calls[0]?.[1]?.onSuccess?.();
    });
    expect(container.querySelector('[data-testid="otp-field"]')?.getAttribute("data-label")).toBe("确认当前邮箱");

    setInputValue(container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement, "111111");
    await submit(container);

    expect(mockRequestEmailChangeOtp).toHaveBeenCalledWith({
      newEmail: "new@example.com",
      otp: "111111",
    });

    unmount();
  });

  it("会话未就绪（无当前邮箱）→ 提交按钮禁用", async () => {
    sessionValue = undefined;
    const { container, unmount } = render();
    await settle();

    const button = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    unmount();
  });
});
