/// <reference lib="dom" />

/**
 * DisableTwoFactorDialog 测试。
 *
 * - 要求密码：渲染密码字段，提交 → disableTwoFactor({ password })
 * - 不要求密码：无密码字段，提交 → disableTwoFactor({})
 * - onSuccess → toast 成功提示并 onOpenChange(false)
 * - 未 open 时不渲染对话框内容
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["为确认身份，请输入您的账户密码。"].join("");
const TEST_FIXTURE_2 = ["pw123456"].join("");

const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));
const mockDisable = mock(() => {});
const mockToastSuccess = mock(() => {});
const mockOnOpenChange = mock(() => {});

let requiresPassword = true;
let disableOptions: { onSuccess?: () => void } = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
}));

mock.module("@better-auth-ui/react/plugins/two-factor", () => ({
  useDisableTwoFactor: (_client: unknown, options?: typeof disableOptions) => {
    disableOptions = options ?? {};
    return { mutateAsync: mockDisable, isPending: false };
  },
}));

mock.module("@/lib/auth/two-factor-plugin", () => ({
  twoFactorPlugin: { id: "twoFactor" },
}));

mock.module("@/lib/auth/use-two-factor-password", () => ({
  useTwoFactorPasswordRequirement: () => ({
    isPending: false,
    requiresPassword,
  }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mock(() => {}) },
}));

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { DisableTwoFactorDialog } = await import("./disable-two-factor-dialog");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    localization: {
      auth: { password: "密码", passwordPlaceholder: "输入密码" },
      settings: { cancel: "取消" },
    },
  };
}

function twoFactorLocalization() {
  return {
    disableTwoFactor: "禁用双因素认证",
    twoFactorDisabled: "双因素认证已禁用",
    twoFactorDescription: "通过第二重验证保护您的账户安全。",
    passwordConfirmation: TEST_FIXTURE_1,
  };
}

function renderDialog(open: boolean) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(DisableTwoFactorDialog, {
        open,
        onOpenChange: mockOnOpenChange,
      }),
    );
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

async function submitForm() {
  const form = document.body.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  requiresPassword = true;
  disableOptions = {};
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockDisable.mockReset();
  mockToastSuccess.mockReset();
  mockOnOpenChange.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAuthPlugin.mockReturnValue({ localization: twoFactorLocalization() });
  document.body.querySelectorAll("[data-slot='alert-dialog-content']").forEach((node) => node.remove());
});

describe("DisableTwoFactorDialog", () => {
  it("要求密码 → 渲染密码字段，提交调用 disableTwoFactor({ password })", async () => {
    const { unmount } = renderDialog(true);
    const passwordInput = document.body.querySelector('input[name="password"]') as HTMLInputElement;
    expect(passwordInput).not.toBeNull();
    expect(document.body.querySelector("[data-slot='alert-dialog-title']")?.textContent).toContain("禁用双因素认证");
    setInputValue(passwordInput, "pw123456");
    await submitForm();
    expect(mockDisable).toHaveBeenCalledTimes(1);
    expect(mockDisable.mock.calls[0]?.[0]).toEqual({ password: TEST_FIXTURE_2 });
    unmount();
  });

  it("不要求密码 → 无密码字段，提交调用 disableTwoFactor({})", async () => {
    requiresPassword = false;
    const { unmount } = renderDialog(true);
    expect(document.body.querySelector('input[name="password"]')).toBeNull();
    await submitForm();
    expect(mockDisable).toHaveBeenCalledTimes(1);
    expect(mockDisable.mock.calls[0]?.[0]).toEqual({});
    unmount();
  });

  it("onSuccess → toast 成功提示并关闭对话框", () => {
    const { unmount } = renderDialog(true);
    act(() => {
      disableOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("双因素认证已禁用");
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("点击取消 → onOpenChange(false)", () => {
    const { unmount } = renderDialog(true);
    const cancel = Array.from(document.body.querySelectorAll("button")).find((node) =>
      node.textContent?.includes("取消"),
    ) as HTMLButtonElement;
    act(() => {
      cancel.click();
    });
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("未 open → 不渲染对话框内容", () => {
    const { unmount } = renderDialog(false);
    expect(document.body.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });
});
