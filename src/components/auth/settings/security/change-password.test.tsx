/// <reference lib="dom" />

/**
 * ChangePassword 测试。
 *
 * - 存在 credential 账号 → 渲染当前密码/新密码（+确认密码）表单
 * - 提交 → useChangePassword({ currentPassword, newPassword, revokeOtherSessions: true })
 * - 确认密码不匹配（confirmPassword 开启）→ toast.error 且不提交
 * - 仅社交账号 → 渲染设置密码卡片；点击发送 → useRequestPasswordReset 携带邮箱与 redirectTo
 * - A-88：email-otp 分支已删除——即使注册 emailOtp 插件也只走「邮件重置链接」，
 *   不再调用 useRequestPasswordResetOtp、不再写 sessionStorage reset-password-otp
 * - 账号列表加载中 → 骨架输入框
 * - 密码可见性切换
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockUseListAccounts = mock(() => ({}));
const mockChangePassword = mock(() => {});
const mockUseChangePassword = mock(() => ({ mutate: mockChangePassword, isPending: false }));
const mockResetFetchOptions = mock(() => {});
const mockUseFetchOptions = mock(() => ({}));
const mockRequestPasswordReset = mock(() => {});
const mockUseRequestPasswordReset = mock(() => ({
  mutate: mockRequestPasswordReset,
  isPending: false,
}));
const mockEmailOtpMutate = mock(() => {});

let capturedPasswordOptions: {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
} = {};

let capturedResetOptions: {
  onSuccess?: (_data: unknown, vars: { email: string }) => void;
  onError?: () => void;
} = {};

import { emailOtpPlugin } from "@better-auth-ui/core/plugins/email-otp";
import * as authUi from "@better-auth-ui/react";

const TEST_FIXTURE_1 = ["两次输入的密码不一致"].join("");
const TEST_FIXTURE_2 = ["该密码已泄露"].join("");

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useSession: mockUseSession,
  useListAccounts: mockUseListAccounts,
  useChangePassword: mockUseChangePassword,
  useFetchOptions: mockUseFetchOptions,
  useRequestPasswordReset: mockUseRequestPasswordReset,
}));

mock.module("@better-auth-ui/react/plugins/email-otp", () => ({
  useRequestPasswordResetOtp: () => ({
    mutate: mockEmailOtpMutate,
    isPending: false,
  }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const { ChangePassword } = await import("./change-password");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    baseURL: "http://localhost:3000",
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    emailAndPassword: {
      enabled: true,
      confirmPassword: true,
      minPasswordLength: 8,
      maxPasswordLength: 64,
    },
    localization: {
      auth: {
        newPassword: "新密码",
        newPasswordPlaceholder: "输入新密码",
        confirmPassword: "确认密码",
        confirmPasswordPlaceholder: "再次输入新密码",
        showPassword: "显示密码",
        hidePassword: "隐藏密码",
        passwordsDoNotMatch: TEST_FIXTURE_1,
        sendResetLink: "发送重置链接",
        resetLinkSentTo: "重置链接已发送到 {{email}}",
        fieldRequired: "该字段为必填项",
        tooShort: "密码至少 {{min}} 位",
        tooLong: "密码最多 {{max}} 位",
        passwordCompromised: TEST_FIXTURE_2,
        passwordStrength: "密码强度",
        passwordWeak: "弱",
        passwordFair: "一般",
        passwordGood: "良好",
        passwordStrong: "强",
      },
      settings: {
        changePassword: "更改密码",
        currentPassword: "当前密码",
        currentPasswordPlaceholder: "输入当前密码",
        updatePassword: "更新密码",
        changePasswordSuccess: "密码已更改",
        setPassword: "设置密码",
        setPasswordDescription: "为账号设置密码",
      },
    },
    viewPaths: {
      auth: { resetPassword: "reset-password" },
      settings: { account: "account", security: "security" },
    },
    plugins: [],
  };
}

function defaultSession() {
  return {
    user: { id: "u1", name: "Alice", email: "a@b.com", image: null },
    session: { id: "s1", token: "t1" },
  };
}

function renderChangePassword() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ChangePassword));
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

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function submitForm(container: HTMLElement) {
  const form = container.querySelector("form")!;
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUseListAccounts.mockReset();
  mockChangePassword.mockReset();
  mockUseChangePassword.mockReset();
  mockResetFetchOptions.mockReset();
  mockUseFetchOptions.mockReset();
  mockRequestPasswordReset.mockReset();
  mockUseRequestPasswordReset.mockReset();
  mockEmailOtpMutate.mockReset();
  sessionStorage.clear();
  capturedPasswordOptions = {};
  capturedResetOptions = {};
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockReturnValue({ data: defaultSession(), isPending: false });
  mockUseListAccounts.mockReturnValue({
    data: [{ id: "c1", providerId: "credential", accountId: "acct-1" }],
    isPending: false,
  });
  mockUseChangePassword.mockImplementation((_client: unknown, options?: typeof capturedPasswordOptions) => {
    capturedPasswordOptions = options ?? {};
    return { mutate: mockChangePassword, mutateAsync: mockChangePassword, isPending: false };
  });
  mockUseFetchOptions.mockReturnValue({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
  });
  mockUseRequestPasswordReset.mockImplementation((_client: unknown, options?: typeof capturedResetOptions) => {
    capturedResetOptions = options ?? {};
    return { mutate: mockRequestPasswordReset, isPending: false };
  });
});

describe("ChangePassword", () => {
  it("credential 账号 → 渲染当前/新密码/确认密码输入框", () => {
    const { container, unmount } = renderChangePassword();
    expect(container.textContent).toContain("更改密码");
    expect(container.querySelector('input[name="currentPassword"]')).not.toBeNull();
    expect(container.querySelector('input[name="newPassword"]')).not.toBeNull();
    expect(container.querySelector('input[name="confirmPassword"]')).not.toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("更新密码");
    unmount();
  });

  it("提交 → changePassword 携带 currentPassword/newPassword/revokeOtherSessions", async () => {
    const { container, unmount } = renderChangePassword();
    setInputValue(container.querySelector('input[name="currentPassword"]') as HTMLInputElement, "old-pass");
    setInputValue(container.querySelector('input[name="newPassword"]') as HTMLInputElement, "new-pass");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "new-pass");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockChangePassword.mock.calls.length).toBe(1);
    expect(mockChangePassword.mock.calls[0]?.[0]).toEqual({
      currentPassword: "old-pass",
      newPassword: "new-pass",
      revokeOtherSessions: true,
    });
    unmount();
  });

  it("确认密码不匹配 → 内联校验错误且不调用 changePassword", async () => {
    const { container, unmount } = renderChangePassword();
    setInputValue(container.querySelector('input[name="currentPassword"]') as HTMLInputElement, "old-pass");
    setInputValue(container.querySelector('input[name="newPassword"]') as HTMLInputElement, "new-pass");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "different");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockChangePassword).not.toHaveBeenCalled();
    expect(container.textContent).toContain("两次输入的密码不一致");
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("confirmPassword 关闭 → 不渲染确认密码输入框", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { ...defaultAuth().emailAndPassword, confirmPassword: false },
    });
    const { container, unmount } = renderChangePassword();
    expect(container.querySelector('input[name="confirmPassword"]')).toBeNull();
    unmount();
  });

  it("仅社交账号 → 设置密码卡片；点击发送 → requestPasswordReset 携带邮箱与 redirectTo", () => {
    mockUseListAccounts.mockReturnValue({
      data: [{ id: "g1", providerId: "github", accountId: "gh-1" }],
      isPending: false,
    });
    const { container, unmount } = renderChangePassword();
    expect(container.textContent).toContain("设置密码");
    const sendButton = container.querySelector("button") as HTMLButtonElement;
    expect(sendButton.textContent).toContain("发送重置链接");
    act(() => {
      sendButton.click();
    });
    expect(mockRequestPasswordReset.mock.calls.length).toBe(1);
    expect(mockRequestPasswordReset.mock.calls[0]?.[0]).toEqual({
      email: "a@b.com",
      redirectTo: "http://localhost:3000/auth/reset-password",
      fetchOptions: { headers: { "x-test": "1" } },
    });
    unmount();
  });

  it("存在 email-otp 插件注册项仍只走邮件重置链接（A-88：死分支删除）", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: emailOtpPlugin.id, passwordReset: true, localization: { sendCode: "发送验证码" } }],
    });
    mockUseListAccounts.mockReturnValue({
      data: [{ id: "g1", providerId: "github", accountId: "gh-1" }],
      isPending: false,
    });
    const { container, unmount } = renderChangePassword();
    const sendButton = container.querySelector("button") as HTMLButtonElement;
    expect(sendButton.textContent).toContain("发送重置链接");
    act(() => {
      sendButton.click();
    });
    expect(mockEmailOtpMutate).not.toHaveBeenCalled();
    expect(mockRequestPasswordReset.mock.calls.length).toBe(1);
    expect(sessionStorage.getItem("better-auth-ui.reset-password-otp")).toBeNull();
    unmount();
  });

  it("存在插件（无 captchaComponent）→ 探测安全降级，不渲染验证码", () => {
    mockUseAuth.mockReturnValue({ ...defaultAuth(), plugins: [{ id: "bare" }] });
    mockUseListAccounts.mockReturnValue({
      data: [{ id: "g1", providerId: "github", accountId: "gh-1" }],
      isPending: false,
    });
    const { container, unmount } = renderChangePassword();
    expect(container.textContent).toContain("设置密码");
    unmount();
  });

  it("发送重置链接成功 → 显示已发送状态", () => {
    mockUseListAccounts.mockReturnValue({
      data: [{ id: "g1", providerId: "github", accountId: "gh-1" }],
      isPending: false,
    });
    const { container, unmount } = renderChangePassword();
    const sendButton = container.querySelector("button") as HTMLButtonElement;
    act(() => {
      sendButton.click();
    });
    act(() => {
      capturedResetOptions.onSuccess?.(null, { email: "a@b.com" });
    });
    expect(container.textContent).toContain("重置链接已发送到 a***@b.com");
    unmount();
  });

  it("账号列表加载中 → 骨架输入框且无实际输入控件", () => {
    mockUseListAccounts.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderChangePassword();
    expect(container.querySelector('input[name="currentPassword"]')).toBeNull();
    expect(container.querySelector('input[name="newPassword"]')).toBeNull();
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    unmount();
  });

  it("密码可见性切换", () => {
    const { container, unmount } = renderChangePassword();
    const currentInput = container.querySelector('input[name="currentPassword"]') as HTMLInputElement;
    expect(currentInput.type).toBe("password");
    const toggle = container.querySelector('button[aria-label="显示密码"]') as HTMLButtonElement;
    act(() => {
      toggle.click();
    });
    expect((container.querySelector('input[name="currentPassword"]') as HTMLInputElement).type).toBe("text");
    unmount();
  });

  it("changePassword onSuccess → 清空三个密码输入框并 toast 成功", async () => {
    const { container, unmount } = renderChangePassword();
    setInputValue(container.querySelector('input[name="currentPassword"]') as HTMLInputElement, "old-pass");
    setInputValue(container.querySelector('input[name="newPassword"]') as HTMLInputElement, "new-pass");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "new-pass");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockChangePassword.mock.calls.length).toBe(1);
    act(() => {
      capturedPasswordOptions.onSuccess?.();
    });
    expect((container.querySelector('input[name="currentPassword"]') as HTMLInputElement).value).toBe("");
    expect((container.querySelector('input[name="newPassword"]') as HTMLInputElement).value).toBe("");
    expect((container.querySelector('input[name="confirmPassword"]') as HTMLInputElement).value).toBe("");
    expect(mockToastSuccess).toHaveBeenCalledWith("密码已更改");
    unmount();
  });

  it("requestPasswordReset onError → resetFetchOptions 清理自定义请求头", () => {
    mockUseListAccounts.mockReturnValue({
      data: [{ id: "g1", providerId: "github", accountId: "gh-1" }],
      isPending: false,
    });
    const { container, unmount } = renderChangePassword();
    const sendButton = container.querySelector("button") as HTMLButtonElement;
    act(() => {
      sendButton.click();
    });
    expect(mockRequestPasswordReset.mock.calls.length).toBe(1);
    act(() => {
      capturedResetOptions.onError?.();
    });
    expect(mockResetFetchOptions).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("必填校验 → 空提交展示 fieldRequired 且不调用 changePassword", async () => {
    const { container, unmount } = renderChangePassword();
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain("该字段为必填项");
    expect(mockChangePassword).not.toHaveBeenCalled();
    unmount();
  });

  it("新密码过短 → 展示 tooShort 校验错误", async () => {
    const { container, unmount } = renderChangePassword();
    setInputValue(container.querySelector('input[name="currentPassword"]') as HTMLInputElement, "old-pass");
    setInputValue(container.querySelector('input[name="newPassword"]') as HTMLInputElement, "short");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "short");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain("密码至少 8 位");
    expect(mockChangePassword).not.toHaveBeenCalled();
    unmount();
  });

  it("changePassword onError → 保留输入（错误提示由全局 ErrorToaster 呈现）", async () => {
    const { container, unmount } = renderChangePassword();
    setInputValue(container.querySelector('input[name="currentPassword"]') as HTMLInputElement, "old-pass");
    setInputValue(container.querySelector('input[name="newPassword"]') as HTMLInputElement, "new-pass");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "new-pass");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockChangePassword.mock.calls.length).toBe(1);
    act(() => {
      capturedPasswordOptions.onError?.({ code: "SOME_ERROR" });
    });
    expect((container.querySelector('input[name="currentPassword"]') as HTMLInputElement).value).toBe("old-pass");
    expect((container.querySelector('input[name="newPassword"]') as HTMLInputElement).value).toBe("new-pass");
    expect(container.textContent).not.toContain("该密码已泄露");
    unmount();
  });

  it("changePassword onError（密码泄露）→ 新密码字段展示泄露提示，输入后清除", async () => {
    const { container, unmount } = renderChangePassword();
    setInputValue(container.querySelector('input[name="currentPassword"]') as HTMLInputElement, "old-pass");
    setInputValue(container.querySelector('input[name="newPassword"]') as HTMLInputElement, "new-pass");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "new-pass");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => {
      capturedPasswordOptions.onError?.({ error: { code: "PASSWORD_COMPROMISED" } });
    });
    expect(container.textContent).toContain("该密码已泄露");
    const newPassword = container.querySelector('input[name="newPassword"]') as HTMLInputElement;
    expect(newPassword.getAttribute("aria-invalid")).toBe("true");
    setInputValue(newPassword, "better-pass");
    expect(container.textContent).not.toContain("该密码已泄露");
    unmount();
  });

  for (const name of ["newPassword", "confirmPassword"] as const) {
    it(`${name} 可见性切换 → 密码/明文互切`, () => {
      const { container, unmount } = renderChangePassword();
      const input = container.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      expect(input.type).toBe("password");
      // 切换按钮位于该输入所在的 InputGroup 内
      const group = input.closest('[data-slot="input-group"]') as HTMLElement;
      const show = group.querySelector('button[aria-label="显示密码"]') as HTMLButtonElement;
      act(() => {
        show.click();
      });
      expect((container.querySelector(`input[name="${name}"]`) as HTMLInputElement).type).toBe("text");
      const hide = group.querySelector('button[aria-label="隐藏密码"]') as HTMLButtonElement;
      act(() => {
        hide.click();
      });
      expect((container.querySelector(`input[name="${name}"]`) as HTMLInputElement).type).toBe("password");
      unmount();
    });
  }
});
