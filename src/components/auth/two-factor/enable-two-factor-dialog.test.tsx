/// <reference lib="dom" />

/**
 * EnableTwoFactorDialog 测试。
 *
 * - 要求密码：渲染密码字段，提交 → enableTwoFactor({ password })
 * - 不要求密码：无密码字段，提交 → enableTwoFactor({})
 * - enable onSuccess(totpURI/backupCodes) → 进入 verify 步骤：QR + 设置密钥 + OTP，输入验证码 → verifyTotp
 * - verify onSuccess → toast 成功并进入 backupCodes 步骤，提交"完成"→ onOpenChange(false)
 * - verify onError → 清空 code
 * - 取消关闭 → onOpenChange(false) 且 resetEnrollment 清理 mutation 缓存
 * - 复制设置密钥按钮 → navigator.clipboard.writeText(secret)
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

import * as realCore from "@better-auth-ui/core";
import * as realAuthUi from "@better-auth-ui/react";
import * as realTwoFactorHooks from "@better-auth-ui/react/plugins/two-factor";
import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["为确认身份，请输入您的账户密码。"].join("");
const TEST_FIXTURE_2 = ["pw123456"].join("");

const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));
const mockEnable = mock(() => {});
const mockResetEnrollment = mock(() => {});
const mockVerify = mock(() => {});
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockOnOpenChange = mock(() => {});
const mockWriteText = mock(() => Promise.resolve());

let requiresPassword = true;
let enableOptions: {
  onSuccess?: (data: { totpURI: string; backupCodes: string[] }) => void;
} = {};
let verifyOptions: { onError?: () => void; onSuccess?: () => void } = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
}));

mock.module("@better-auth-ui/react/plugins/two-factor", () => ({
  ...realTwoFactorHooks,
  useEnableTwoFactor: (_client: unknown, options?: typeof enableOptions) => {
    enableOptions = options ?? {};
    return { mutateAsync: mockEnable, isPending: false, reset: mockResetEnrollment };
  },
  useVerifyTotp: (_client: unknown, options?: typeof verifyOptions) => {
    verifyOptions = options ?? {};
    return { mutateAsync: mockVerify, isPending: false };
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

mock.module("@better-auth-ui/core", () => ({
  ...realCore,
  createQrCodeSvgData: (uri: string) => ({ path: `P:${uri}`, size: 21 }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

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
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
          const next = e.target.value.replace(/\D/g, "");
          props.onChange(next);
          if (next.length === props.length) {
            props.onComplete?.(next);
          }
        },
      }),
    ),
}));

mock.module("./backup-codes", () => ({
  BackupCodes: ({ codes }: { codes: string[] }) =>
    React.createElement("div", {
      "data-testid": "backup-codes",
      "data-codes": codes.join(","),
    }),
}));

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { EnableTwoFactorDialog } = await import("./enable-two-factor-dialog");

const TOTP_URI = "otpauth://totp/App:user?secret=SECRET123&issuer=App";
const BACKUP_CODES = ["aaaa-1111", "bbbb-2222"];

function defaultAuth() {
  return {
    authClient: { id: "client" },
    localization: {
      auth: { password: "密码", passwordPlaceholder: "输入密码" },
      settings: { cancel: "取消", copyToClipboard: "复制" },
    },
  };
}

function twoFactorLocalization() {
  return {
    twoFactor: "双因素认证",
    twoFactorDescription: "通过第二重验证保护您的账户安全。",
    twoFactorEnabled: "双因素认证已启用",
    chooseEnrollmentMethod: "选择启用方式",
    authenticatorApp: "身份验证器",
    deliveredCode: "邮件验证码",
    authenticatorAppDescription: "使用身份验证器 App 生成验证码。",
    deliveredCodeDescription: "通过邮件接收验证码。",
    passwordConfirmation: TEST_FIXTURE_1,
    scanQrCode: "使用身份验证器 App 扫描二维码",
    authenticatorCode: "身份验证器验证码",
    setupKey: "设置密钥",
    setupKeyCopied: "已复制",
    setupKeyCopyFailed: "复制设置密钥失败",
    enableTwoFactor: "启用双因素认证",
    verify: "验证",
    done: "完成",
  };
}

function defaultPlugin() {
  return { codeLength: 6, enrollmentMethods: ["totp", "otp"], localization: twoFactorLocalization() };
}

function renderDialog() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(EnableTwoFactorDialog, {
        open: true,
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

function bodyButton(text: string): HTMLButtonElement {
  const buttons = Array.from(document.body.querySelectorAll("button")) as HTMLButtonElement[];
  const button = buttons.find((node) => node.textContent?.includes(text));
  if (!button) throw new Error(`未找到按钮: ${text}`);
  return button;
}

async function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  await act(async () => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submitForm() {
  const form = document.body.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

function openVerifyStep() {
  const { container, unmount } = renderDialog();
  act(() => {
    enableOptions.onSuccess?.({ totpURI: TOTP_URI, backupCodes: BACKUP_CODES });
  });
  return { container, unmount };
}

beforeEach(() => {
  requiresPassword = true;
  enableOptions = {};
  verifyOptions = {};
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockEnable.mockReset();
  mockResetEnrollment.mockReset();
  mockVerify.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockWriteText.mockReset();
  mockOnOpenChange.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAuthPlugin.mockReturnValue(defaultPlugin());
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mockWriteText },
    configurable: true,
  });
  document.body.querySelectorAll("[data-slot='dialog-content']").forEach((node) => node.remove());
});

describe("EnableTwoFactorDialog", () => {
  it("要求密码 → 渲染密码字段，提交调用 enableTwoFactor({ password })", async () => {
    const { unmount } = renderDialog();
    const passwordInput = document.body.querySelector('input[name="password"]') as HTMLInputElement;
    expect(passwordInput).not.toBeNull();
    await setInputValue(passwordInput, "pw123456");
    await submitForm();
    expect(mockEnable).toHaveBeenCalledTimes(1);
    expect(mockEnable.mock.calls[0]?.[0]).toEqual({ method: "totp", password: TEST_FIXTURE_2 });
    unmount();
  });

  it("不要求密码 → 无密码字段，提交调用 enableTwoFactor({})", async () => {
    requiresPassword = false;
    const { unmount } = renderDialog();
    expect(document.body.querySelector('input[name="password"]')).toBeNull();
    await submitForm();
    expect(mockEnable).toHaveBeenCalledTimes(1);
    expect(mockEnable.mock.calls[0]?.[0]).toEqual({ method: "totp" });
    unmount();
  });

  it("切换投递验证码方法 → enableTwoFactor 携带 method: otp", async () => {
    requiresPassword = false;
    const { unmount } = renderDialog();
    const deliveredCodeTab = Array.from(document.body.querySelectorAll("button")).find((node) =>
      node.textContent?.includes("邮件验证码"),
    );
    expect(deliveredCodeTab).not.toBeUndefined();
    act(() => {
      deliveredCodeTab?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
      deliveredCodeTab?.click();
    });
    expect(document.body.textContent).toContain("通过邮件接收验证码。");
    await submitForm();
    expect(mockEnable.mock.calls[0]?.[0]).toEqual({ method: "otp" });
    unmount();
  });

  it("enable onSuccess → verify 步骤渲染 QR/设置密钥/OTP，输入验证码调用 verifyTotp", async () => {
    const { unmount } = openVerifyStep();
    expect(document.body.querySelector('[data-slot="dialog-description"]')?.textContent).toContain(
      "使用身份验证器 App 扫描二维码",
    );
    expect(document.body.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    const setupKey = document.body.querySelector('input[id="two-factor-setup-key"]') as HTMLInputElement;
    expect(setupKey.value).toBe("SECRET123");
    const otpInput = document.body.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(otpInput, "123456");
    expect(mockVerify).toHaveBeenCalledTimes(1);
    expect(mockVerify.mock.calls[0]?.[0]).toEqual({ code: "123456" });
    unmount();
  });

  it("verify onSuccess → toast 成功 + backupCodes 步骤，提交'完成'关闭对话框", async () => {
    const { unmount } = openVerifyStep();
    act(() => {
      verifyOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("双因素认证已启用");
    const backupCodes = document.body.querySelector('[data-testid="backup-codes"]');
    expect(backupCodes?.getAttribute("data-codes")).toBe(BACKUP_CODES.join(","));
    await submitForm();
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });

  it("verify onError → 清空已输入的 code", async () => {
    const { unmount } = openVerifyStep();
    const otpInput = document.body.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(otpInput, "123456");
    expect(otpInput.value).toBe("123456");
    act(() => {
      verifyOptions.onError?.();
    });
    expect(otpInput.value).toBe("");
    unmount();
  });

  it("点击取消 → onOpenChange(false) 且 resetEnrollment 清理缓存", () => {
    const { unmount } = renderDialog();
    act(() => {
      bodyButton("取消").click();
    });
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    expect(mockResetEnrollment).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("复制设置密钥 → clipboard.writeText(secret)", async () => {
    const { unmount } = openVerifyStep();
    const copyButton = document.body.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
    expect(copyButton).not.toBeNull();
    await act(async () => {
      copyButton.click();
      await Promise.resolve();
    });
    expect(mockWriteText).toHaveBeenCalledWith("SECRET123");
    unmount();
  });

  it("连续复制设置密钥 → 复用既有复位定时器", async () => {
    const { unmount } = openVerifyStep();
    await act(async () => {
      const first = document.body.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
      first.click();
      await Promise.resolve();
    });
    await act(async () => {
      const second = document.body.querySelector('button[aria-label="已复制"]') as HTMLButtonElement;
      expect(second).not.toBeNull();
      second.click();
      await Promise.resolve();
    });
    expect(mockWriteText).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("复制设置密钥失败 → toast 提示复制失败", async () => {
    mockWriteText.mockRejectedValueOnce(new Error("clipboard denied"));
    const { unmount } = openVerifyStep();
    await act(async () => {
      const copyButton = document.body.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
      copyButton.click();
      await Promise.resolve();
    });
    expect(mockToastError).toHaveBeenCalledWith("复制设置密钥失败");
    unmount();
  });

  it("复制后等待复位计时器 → 设置密钥状态恢复", async () => {
    const { unmount } = openVerifyStep();
    await act(async () => {
      const copyButton = document.body.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
      copyButton.click();
      await Promise.resolve();
    });
    expect(document.body.querySelector('button[aria-label="已复制"]')).not.toBeNull();
    const { promise: waitReset, resolve: flushReset } = Promise.withResolvers<void>();
    setTimeout(flushReset, 2100);
    await act(() => waitReset);
    expect(document.body.querySelector('button[aria-label="复制"]')).not.toBeNull();
    unmount();
  });

  it("verify 步骤表单提交触发 verifyCode（非 OTP onComplete 路径）", async () => {
    const { unmount } = openVerifyStep();
    const otpInput = document.body.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(otpInput, "123456");
    await submitForm();
    expect(mockVerify).toHaveBeenCalledWith({ code: "123456" });
    unmount();
  });

  it("非法 TOTP URI → setupKey 解析兜底为 null（密钥字段不渲染）", () => {
    const { unmount } = renderDialog();
    act(() => {
      enableOptions.onSuccess?.({
        totpURI: "not-a-valid-url",
        backupCodes: BACKUP_CODES,
      });
    });
    expect(document.body.querySelector('input[id="two-factor-setup-key"]')).toBeNull();
    unmount();
  });

  it("verify 步骤提交短验证码被长度守卫拒绝", async () => {
    const { unmount } = openVerifyStep();
    const otpInput = document.body.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(otpInput, "123");
    await submitForm();
    expect(mockVerify).not.toHaveBeenCalled();
    unmount();
  });

  it("复制后关闭对话框 → 清理复位定时器", async () => {
    const { unmount } = openVerifyStep();
    await act(async () => {
      const copyButton = document.body.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
      copyButton.click();
      await Promise.resolve();
    });
    act(() => {
      bodyButton("取消").click();
    });
    expect(mockOnOpenChange).toHaveBeenCalledWith(false);
    expect(mockResetEnrollment).toHaveBeenCalledTimes(1);
    unmount();
  });
});
