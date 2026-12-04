/// <reference lib="dom" />

/**
 * ChangeEmail 测试。
 *
 * - 会话存在时渲染邮箱输入框（默认值来自 session.user.email）与提交按钮
 * - 会话加载中渲染骨架且提交按钮禁用
 * - 表单提交 → useChangeEmail({ newEmail, callbackURL })，
 *   callbackURL 由 getViewURL(baseURL, basePaths.settings, viewPaths.settings.account) 生成
 * - onSuccess → toast.success(changeEmailSuccess)
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockChangeEmail = mock(() => {});
const mockUseChangeEmail = mock(() => ({ mutate: mockChangeEmail, isPending: false }));

let capturedChangeOptions: { onSuccess?: () => void } = {};

import * as authUi from "@better-auth-ui/react";

/** auth-flows 字典桩（A-34 收件箱说明与 pending 态文案） */
const FLOW_COPY: Record<string, string> = {
  "changeEmail.confirmationGoesToCurrent": "确认邮件会发往你当前的邮箱（不是新邮箱）；点击确认后新邮箱才会生效。",
  "changeEmail.unverifiedNotice": "你的邮箱尚未验证，确认邮件将发往新邮箱。",
  "changeEmail.sentToCurrent": "确认邮件已发往你当前的邮箱 {{email}}；点击确认后，新邮箱 {{newEmail}} 才会生效。",
  "changeEmail.pending": "等待你在当前邮箱确认",
  "changeEmail.resend": "重新发送确认邮件",
};

mock.module("next-intlayer", () => ({
  useIntlayer: () => FLOW_COPY,
  useLocale: () => ({ locale: "zh-CN" }),
}));

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useSession: mockUseSession,
  useChangeEmail: mockUseChangeEmail,
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const { ChangeEmail } = await import("./change-email");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    baseURL: "http://localhost:3000",
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    localization: {
      auth: {
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "该字段为必填项",
        invalidEmail: "请输入有效的邮箱地址",
      },
      settings: { changeEmail: "更改邮箱", updateEmail: "更新邮箱", changeEmailSuccess: "邮箱已更新" },
    },
    viewPaths: {
      settings: { account: "account", security: "security" },
    },
  };
}

function defaultSession() {
  return {
    user: { id: "u1", name: "Alice", email: "a@b.com", image: null },
    session: { id: "s1", token: "t1" },
  };
}

function renderChangeEmail() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ChangeEmail));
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
  mockChangeEmail.mockReset();
  mockUseChangeEmail.mockReset();
  capturedChangeOptions = {};
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockReturnValue({ data: defaultSession(), isPending: false });
  mockUseChangeEmail.mockImplementation((_client: unknown, options?: { onSuccess?: () => void }) => {
    capturedChangeOptions = options ?? {};
    return { mutate: mockChangeEmail, mutateAsync: mockChangeEmail, isPending: false };
  });
});

describe("ChangeEmail", () => {
  it("渲染标题、邮箱输入框（默认值来自会话）与提交按钮", () => {
    const { container, unmount } = renderChangeEmail();
    expect(container.textContent).toContain("更改邮箱");
    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement;
    expect(emailInput).not.toBeNull();
    expect(emailInput.type).toBe("email");
    expect(emailInput.value).toBe("a@b.com");
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("更新邮箱");
    unmount();
  });

  it("会话加载中 → 骨架输入框且提交按钮禁用", () => {
    mockUseSession.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderChangeEmail();
    expect(container.querySelector('input[name="email"]')).toBeNull();
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    unmount();
  });

  it("提交 → changeEmail 携带 newEmail 与生成的 callbackURL", async () => {
    const { container, unmount } = renderChangeEmail();
    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "new@b.com");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockChangeEmail.mock.calls.length).toBe(1);
    expect(mockChangeEmail.mock.calls[0]?.[0]).toEqual({
      newEmail: "new@b.com",
      callbackURL: "http://localhost:3000/dashboard/settings/account",
    });
    unmount();
  });

  it("changeEmail onSuccess → toast.success(changeEmailSuccess)", () => {
    renderChangeEmail();
    expect(capturedChangeOptions.onSuccess).toBeDefined();
    act(() => {
      capturedChangeOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("邮箱已更新");
  });

  it("空邮箱提交 → 展示必填校验错误且不调用 changeEmail", async () => {
    const { container, unmount } = renderChangeEmail();
    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain("该字段为必填项");
    expect(mockChangeEmail).not.toHaveBeenCalled();
    unmount();
  });

  it("无效邮箱提交 → 展示 invalidEmail 校验错误；改为合法邮箱后错误清除", async () => {
    const { container, unmount } = renderChangeEmail();
    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement;
    setInputValue(emailInput, "not-an-email");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain("请输入有效的邮箱地址");
    expect(mockChangeEmail).not.toHaveBeenCalled();
    setInputValue(emailInput, "fixed@b.com");
    expect(container.textContent).not.toContain("请输入有效的邮箱地址");
    unmount();
  });
});
