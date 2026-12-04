/// <reference lib="dom" />

/**
 * RegenerateBackupCodesDialog 测试。
 *
 * - 要求密码：渲染密码字段，提交 → generateBackupCodes({ password })
 * - 不要求密码：无密码字段，提交 → generateBackupCodes({})
 * - onSuccess → BackupCodes 展示新代码 + toast 成功，提交"完成"→ onOpenChange(false)
 * - 关闭对话框 → resetGeneration 清理缓存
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
import * as realTwoFactorHooks from "@better-auth-ui/react/plugins/two-factor";
import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["为确认身份，请输入您的账户密码。"].join("");
const TEST_FIXTURE_2 = ["pw123456"].join("");

const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));
const mockGenerate = mock(() => {});
const mockResetGeneration = mock(() => {});
const mockToastSuccess = mock(() => {});
const mockOnOpenChange = mock(() => {});

let requiresPassword = true;
let generateOptions: {
  onSuccess?: (data: { backupCodes: string[] }) => void;
} = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
}));

mock.module("@better-auth-ui/react/plugins/two-factor", () => ({
  ...realTwoFactorHooks,
  useGenerateBackupCodes: (_client: unknown, options?: typeof generateOptions) => {
    generateOptions = options ?? {};
    return { mutateAsync: mockGenerate, isPending: false, reset: mockResetGeneration };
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

mock.module("./backup-codes", () => ({
  BackupCodes: ({ codes }: { codes: string[] }) =>
    React.createElement("div", {
      "data-testid": "backup-codes",
      "data-codes": codes.join(","),
    }),
}));

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { RegenerateBackupCodesDialog } = await import("./regenerate-backup-codes-dialog");

const NEW_CODES = ["cccc-3333", "dddd-4444"];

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
    backupCodes: "备用代码",
    backupCodesDescription: "请妥善保存这些备用代码，每个只能使用一次。",
    backupCodesRegenerated: "备用代码已重新生成",
    passwordConfirmation: TEST_FIXTURE_1,
    regenerateBackupCodes: "重新生成备用代码",
    done: "完成",
  };
}

function renderDialog(open: boolean) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(RegenerateBackupCodesDialog, {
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
  generateOptions = {};
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockGenerate.mockReset();
  mockResetGeneration.mockReset();
  mockToastSuccess.mockReset();
  mockOnOpenChange.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAuthPlugin.mockReturnValue({ localization: twoFactorLocalization() });
  document.body.querySelectorAll("[data-slot='alert-dialog-content']").forEach((node) => node.remove());
});

describe("RegenerateBackupCodesDialog", () => {
  it("要求密码 → 渲染密码字段，提交调用 generateBackupCodes({ password })", async () => {
    const { unmount } = renderDialog(true);
    const passwordInput = document.body.querySelector('input[name="password"]') as HTMLInputElement;
    expect(passwordInput).not.toBeNull();
    setInputValue(passwordInput, "pw123456");
    await submitForm();
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(mockGenerate.mock.calls[0]?.[0]).toEqual({ password: TEST_FIXTURE_2 });
    unmount();
  });

  it("不要求密码 → 无密码字段，提交调用 generateBackupCodes({})", async () => {
    requiresPassword = false;
    const { unmount } = renderDialog(true);
    expect(document.body.querySelector('input[name="password"]')).toBeNull();
    await submitForm();
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(mockGenerate.mock.calls[0]?.[0]).toEqual({});
    unmount();
  });

  it("onSuccess → BackupCodes 展示新代码 + toast，提交'完成'关闭", async () => {
    const { unmount } = renderDialog(true);
    act(() => {
      generateOptions.onSuccess?.({ backupCodes: NEW_CODES });
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("备用代码已重新生成");
    expect(document.body.querySelector('[data-testid="backup-codes"]')?.getAttribute("data-codes")).toBe(
      NEW_CODES.join(","),
    );
    await submitForm();
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("关闭对话框 → resetGeneration 清理缓存", () => {
    const { unmount } = renderDialog(true);
    const cancel = Array.from(document.body.querySelectorAll("button")).find((node) =>
      node.textContent?.includes("取消"),
    ) as HTMLButtonElement;
    act(() => {
      cancel.click();
    });
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    expect(mockResetGeneration).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("未 open → 不渲染对话框内容", () => {
    const { unmount } = renderDialog(false);
    expect(document.body.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });
});
