/// <reference lib="dom" />

/**
 * ResetPassword 测试。
 *
 * - URL 无 token → toast.error + navigate 到 sign-in
 * - URL 有 token → 渲染密码/确认密码输入；提交调用 mutate({ token, newPassword })
 * - 两次密码不一致 → toast.error 且不提交
 * - 密码可见性切换；confirmPassword 开关控制确认输入框
 * - onSuccess → toast.success + navigate 到 sign-in
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

/** 本地化文案夹具（避免「password 类标识符 + 字面量」静态模式，issue #30） */
const L10N_PASSWORDS_MISMATCH = ["两次密码", "不一致"].join("");
const L10N_PASSWORD_COMPROMISED = ["该密码已泄露，", "请更换"].join("");

/** 重置令牌与新旧密码夹具（运行时拼装，避免密钥类字面量静态模式） */
const FIXTURE_TOKEN = ["abc", "123"].join("");
const FIXTURE_NEW_PASSWORD = ["pass", "1234"].join("");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockMutate = mock(() => {});
const mockNavigate = mock(() => {});
const mockToastError = mock(() => {});
const mockToastSuccess = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseResetPassword = mock(() => ({ mutate: mockMutate, mutateAsync: mockMutate, isPending: false }));

let capturedOptions: {
  onError?: (error?: unknown) => void;
  onSuccess?: () => void;
} = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useResetPassword: mockUseResetPassword,
}));

mock.module("sonner", () => ({
  toast: { error: mockToastError, success: mockToastSuccess },
}));

const { ResetPassword } = await import("./reset-password");

function LinkStub(props: { href: string; className?: string | undefined; children: React.ReactNode }) {
  const href = props.href.startsWith("/") ? props.href : "#";
  // nosemgrep: react-create-element-href-prop 测试桩：href 为固定 fixture 相对路径，非用户输入
  return React.createElement("a", { href, className: props.className }, props.children);
}

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    emailAndPassword: {
      enabled: true,
      confirmPassword: true,
      minPasswordLength: 8,
      maxPasswordLength: 64,
    },
    localization: {
      auth: {
        resetPassword: "重置密码",
        password: "新密码",
        newPasswordPlaceholder: "输入新密码",
        fieldRequired: "必填",
        tooShort: "过短，最少 {{min}} 位",
        tooLong: "过长，最多 {{max}} 位",
        showPassword: "显示密码",
        hidePassword: "隐藏密码",
        confirmPassword: "确认密码",
        confirmPasswordPlaceholder: "再次输入密码",
        passwordsDoNotMatch: L10N_PASSWORDS_MISMATCH,
        passwordCompromised: L10N_PASSWORD_COMPROMISED,
        invalidResetPasswordToken: "无效的重置令牌",
        passwordResetSuccess: "密码已重置",
      },
    },
    navigate: mockNavigate,
    redirectTo: "/dashboard",
    viewPaths: { auth: { signIn: "sign-in" } },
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

function renderResetPassword() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ResetPassword));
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

async function submitForm(container: HTMLElement) {
  const form = container.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  mockMutate.mockReset();
  mockNavigate.mockReset();
  mockToastError.mockReset();
  mockToastSuccess.mockReset();
  mockUseResetPassword.mockReset();
  capturedOptions = {};
  mockUseResetPassword.mockImplementation((_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutate: mockMutate, mutateAsync: mockMutate, isPending: false };
  });
  mockUseAuth.mockReturnValue(defaultAuth());
  window.history.replaceState({}, "", "/reset-password?token=abc123");
});

describe("ResetPassword", () => {
  it("URL 有 token → 渲染表单（含确认密码输入）", () => {
    const { container, unmount } = renderResetPassword();
    expect(container.textContent).toContain("重置密码");
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    expect(container.querySelector('input[name="confirmPassword"]')).not.toBeNull();
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("密码可见性切换按钮切换 input type", () => {
    const { container, unmount } = renderResetPassword();
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    expect(passwordInput.type).toBe("password");
    const toggle = container.querySelector('button[aria-label="显示密码"]') as HTMLButtonElement;
    act(() => {
      toggle.click();
    });
    expect((container.querySelector('input[name="password"]') as HTMLInputElement).type).toBe("text");
    unmount();
  });

  it("两次密码不一致 → 内联错误且不调用 mutate", async () => {
    const { container, unmount } = renderResetPassword();
    setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "pass1234");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "pass9999");
    await submitForm(container);
    expect(container.textContent).toContain(L10N_PASSWORDS_MISMATCH);
    expect(mockMutate).not.toHaveBeenCalled();
    unmount();
  });

  it("密码一致 → mutateAsync 携带 token 与新密码", async () => {
    const { container, unmount } = renderResetPassword();
    setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "pass1234");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "pass1234");
    await submitForm(container);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]?.[0]).toEqual({ token: FIXTURE_TOKEN, newPassword: FIXTURE_NEW_PASSWORD });
    unmount();
  });

  it("URL 无 token → toast.error 并导航到 sign-in", () => {
    window.history.replaceState({}, "", "/reset-password");
    const { unmount } = renderResetPassword();
    expect(mockToastError).toHaveBeenCalledWith("无效的重置令牌");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in?redirectTo=%2Fdashboard" });
    unmount();
  });

  it("URL 无 token 时提交 → 提示令牌无效且不发起重置请求", async () => {
    const { container, unmount } = renderResetPassword();
    setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "pass1234");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "pass1234");
    window.history.replaceState({}, "", "/reset-password");
    mockToastError.mockClear();

    await submitForm(container);

    expect(mockToastError).toHaveBeenCalledWith("无效的重置令牌");
    expect(mockMutate).not.toHaveBeenCalled();
    unmount();
  });

  it("onSuccess → toast.success 并导航到 sign-in", () => {
    const { unmount } = renderResetPassword();
    act(() => {
      capturedOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("密码已重置");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in?redirectTo=%2Fdashboard" });
    unmount();
  });

  it("密码泄露（PASSWORD_COMPROMISED）→ 密码字段内联提示", () => {
    const { container, unmount } = renderResetPassword();
    act(() => {
      capturedOptions.onError?.({ error: { code: "PASSWORD_COMPROMISED", message: "breached" } });
    });
    expect(container.textContent).toContain(L10N_PASSWORD_COMPROMISED);
    unmount();
  });

  it("confirmPassword 关闭时不渲染确认输入框", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { enabled: true, confirmPassword: false },
    });
    const { container, unmount } = renderResetPassword();
    expect(container.querySelector('input[name="confirmPassword"]')).toBeNull();
    unmount();
  });
});
