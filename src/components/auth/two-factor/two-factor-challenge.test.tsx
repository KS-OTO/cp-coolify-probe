/// <reference lib="dom" />

/**
 * TwoFactorChallenge 测试。
 *
 * - 默认（无存储）方法列表为 totp/otp，渲染 totp 挑战 + 替代方法切换项
 * - 输入完整验证码 → verifyTotp({ code })；trustDevice 开启时携带 trustDevice: true
 * - otp 方法：先点"发送邮件验证码"触发 useSendTwoFactorOtp，成功后冷却文案 + resend 按钮，再提交 → verifyTwoFactorOtp
 * - backup 方法：切到备用代码后输入 backupCode 提交 → verifyBackupCode({ code })
 * - 验证成功 → 清除 two-factor-methods 存储并 navigate 到 redirectTo
 * - 验证失败 → 清空已输入的 code
 * - backupCodes 关闭时不渲染"使用备用代码"入口
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import * as realAuthUi from "@better-auth-ui/react";
import * as realTwoFactorHooks from "@better-auth-ui/react/plugins/two-factor";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));
const mockUseSession = mock(() => ({ data: { user: { id: "u1" } }, isPending: false }));
const mockVerifyTotp = mock(() => {});
const mockVerifyTwoFactorOtp = mock(() => {});
const mockVerifyBackupCode = mock(() => {});
const mockSendTwoFactorOtp = mock(() => {});
const mockStartCooldown = mock(() => {});
const mockUseResendCooldown = mock(() => ({
  cooldown: 0,
  isCoolingDown: false,
  startCooldown: mockStartCooldown,
}));

let totpOptions: { onError?: () => void; onSuccess?: () => void } = {};
let otpOptions: { onError?: () => void; onSuccess?: () => void } = {};
let backupOptions: { onSuccess?: () => void } = {};
let sendOtpOptions: { onSuccess?: () => void } = {};
let cooldownSeconds = 0;

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
  useSession: mockUseSession,
}));

mock.module("@better-auth-ui/react/plugins/two-factor", () => ({
  ...realTwoFactorHooks,
  useSendTwoFactorOtp: (_client: unknown, options?: typeof sendOtpOptions) => {
    sendOtpOptions = options ?? {};
    return { mutateAsync: mockSendTwoFactorOtp, isPending: false };
  },
  useVerifyTotp: (_client: unknown, options?: typeof totpOptions) => {
    totpOptions = options ?? {};
    return { mutateAsync: mockVerifyTotp, isPending: false };
  },
  useVerifyTwoFactorOtp: (_client: unknown, options?: typeof otpOptions) => {
    otpOptions = options ?? {};
    return { mutateAsync: mockVerifyTwoFactorOtp, isPending: false };
  },
  useVerifyBackupCode: (_client: unknown, options?: typeof backupOptions) => {
    backupOptions = options ?? {};
    return { mutateAsync: mockVerifyBackupCode, isPending: false };
  },
}));

mock.module("@/lib/auth/two-factor-plugin", () => ({
  twoFactorPlugin: { id: "twoFactor" },
}));

mock.module("@/lib/auth/use-resend-cooldown", () => ({
  RESEND_COOLDOWN_SECONDS: 60,
  useResendCooldown: mockUseResendCooldown,
}));

// OTP 槽位交互属于 OtpField/InputOTP 的契约，这里用受控 input stub 聚焦挑战流程。
mock.module("../otp-field", () => ({
  OtpField: (props: {
    label: string;
    length: number;
    name?: string;
    value: string;
    onChange: (value: string) => void;
    onComplete?: (value: string) => void;
    disabled?: boolean;
  }) =>
    React.createElement(
      "div",
      { "data-testid": "otp-field", "data-label": props.label, "data-length": String(props.length) },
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

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { TwoFactorChallenge } = await import("./two-factor-challenge");

const METHODS_KEY = "better-auth-ui.two-factor-methods";

function LinkStub(props: { href: string; className?: string | undefined; children: React.ReactNode }) {
  const href = props.href.startsWith("/") ? props.href : "#";
  // nosemgrep: react-create-element-href-prop 测试桩：href 为固定 fixture 相对路径，非用户输入
  return React.createElement("a", { href, className: props.className }, props.children);
}

function defaultAuth(enabledMethods: Array<"totp" | "otp"> = ["totp"]) {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    // A-33：挑战页可渲染方法 = 服务端启用方法 ∩ 登录响应记录方法
    capabilities: { twoFactorMethods: enabledMethods },
    localization: {
      auth: {
        resend: "重新发送",
        resendIn: "{{seconds}} 秒后可重发",
      },
    },
    navigate: mockNavigate,
    redirectTo: "/dashboard",
    viewPaths: { auth: { signIn: "sign-in" } },
    Link: LinkStub,
  };
}

function twoFactorLocalization() {
  return {
    twoFactor: "双因素认证",
    authenticatorCode: "身份验证器验证码",
    authenticatorCodeDescription: "输入身份验证器中的 6 位验证码",
    emailedCode: "邮件验证码",
    emailedCodeDescription: "输入发送到您邮箱的验证码",
    backupCode: "备用代码",
    backupCodeDescription: "输入一个备用代码",
    useAuthenticator: "使用身份验证器",
    useEmailedCode: "使用邮件验证码",
    useBackupCode: "使用备用代码",
    trustDevice: "信任此设备 30 天",
    sendEmailCode: "发送邮件验证码",
    verify: "验证",
    backToSignIn: "返回登录",
  };
}

function defaultPlugin() {
  return {
    backupCodes: true,
    codeLength: 6,
    trustDevice: false,
    localization: twoFactorLocalization(),
  };
}

function renderChallenge() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const queryClient = new QueryClient();
  act(() => {
    root.render(
      React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(TwoFactorChallenge)),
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

async function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  await act(async () => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submitForm(container: HTMLElement) {
  const form = container.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

async function clickButton(container: HTMLElement, text: string) {
  const buttons = Array.from(container.querySelectorAll("button")) as HTMLButtonElement[];
  const button = buttons.find((node) => node.textContent?.includes(text));
  if (!button) throw new Error(`未找到按钮: ${text}`);
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockVerifyTotp.mockReset();
  mockVerifyTwoFactorOtp.mockReset();
  mockVerifyBackupCode.mockReset();
  mockSendTwoFactorOtp.mockReset();
  mockStartCooldown.mockReset();
  cooldownSeconds = 0;
  totpOptions = {};
  otpOptions = {};
  backupOptions = {};
  sendOtpOptions = {};
  mockUseResendCooldown.mockImplementation(() => ({
    cooldown: cooldownSeconds,
    isCoolingDown: cooldownSeconds > 0,
    startCooldown: mockStartCooldown,
  }));
  mockStartCooldown.mockImplementation((seconds: number) => {
    cooldownSeconds = seconds;
  });
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAuthPlugin.mockReturnValue(defaultPlugin());
  sessionStorage.clear();
  sessionStorage.setItem(METHODS_KEY, JSON.stringify(["totp"]));
});

describe("TwoFactorChallenge", () => {
  it("默认渲染 totp 挑战、描述与替代方法入口", () => {
    const { container, unmount } = renderChallenge();
    expect(container.textContent).toContain("双因素认证");
    expect(container.textContent).toContain("输入身份验证器中的 6 位验证码");
    const otpField = container.querySelector('[data-testid="otp-field"]');
    expect(otpField?.getAttribute("data-label")).toBe("身份验证器验证码");
    expect(otpField?.getAttribute("data-length")).toBe("6");
    // A-33：服务端只启用 totp 时，挑战页不得出现「邮件验证码」入口（点击必失败的死通道）
    expect(container.textContent).not.toContain("使用邮件验证码");
    expect(container.textContent).toContain("使用备用代码");
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("验证");
    unmount();
  });

  it("A-33：服务端仅启用 totp 时，即使登录响应记录了 otp 也不渲染邮件码通道", () => {
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["totp", "otp"]));
    const { container, unmount } = renderChallenge();
    expect(container.textContent).not.toContain("使用邮件验证码");
    expect(container.textContent).not.toContain("发送邮件验证码");
    expect(container.querySelector('[data-testid="otp-field"]')?.getAttribute("data-label")).toBe("身份验证器验证码");
    unmount();
  });

  it("输入完整验证码 → verifyTotp 携带 code", async () => {
    const { container, unmount } = renderChallenge();
    const input = container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(input, "123456");
    expect(mockVerifyTotp).toHaveBeenCalledTimes(1);
    expect(mockVerifyTotp.mock.calls[0]?.[0]).toEqual({ code: "123456" });
    unmount();
  });

  it("trustDevice 开启且勾选 → verifyTotp 携带 trustDevice: true", async () => {
    mockUseAuthPlugin.mockReturnValue({ ...defaultPlugin(), trustDevice: true });
    const { container, unmount } = renderChallenge();
    const checkbox = container.querySelector('[data-slot="checkbox"]') as HTMLElement;
    act(() => {
      checkbox.click();
    });
    const input = container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(input, "123456");
    expect(mockVerifyTotp.mock.calls[0]?.[0]).toEqual({ code: "123456", trustDevice: true });
    unmount();
  });

  it("otp 方法：发送邮件验证码 → 冷却 + resend，再提交 → verifyTwoFactorOtp", async () => {
    // A-33：仅当服务端启用 otp（假想 email-otp 落地）时，挑战页才渲染邮件码通道
    mockUseAuth.mockReturnValue(defaultAuth(["totp", "otp"]));
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["otp"]));
    const { container, unmount } = renderChallenge();
    const otpInput = container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    // 请求前 OTP 输入禁用，且渲染"发送邮件验证码"按钮
    expect(otpInput.disabled).toBe(true);
    await clickButton(container, "发送邮件验证码");
    expect(mockSendTwoFactorOtp).toHaveBeenCalledTimes(1);
    expect(mockSendTwoFactorOtp.mock.calls[0]?.[0]).toBeUndefined();

    act(() => {
      sendOtpOptions.onSuccess?.();
    });
    // 发送成功 → 冷却中 resend 按钮 + OTP 输入恢复可用
    expect(container.textContent).toContain("60 秒后可重发");
    expect((container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement).disabled).toBe(false);

    await setInputValue(otpInput, "654321");
    expect(mockVerifyTwoFactorOtp).toHaveBeenCalledTimes(1);
    expect(mockVerifyTwoFactorOtp.mock.calls[0]?.[0]).toEqual({ code: "654321" });
    unmount();
  });

  it("backup 方法：切到备用代码输入并提交 → verifyBackupCode", async () => {
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["totp"]));
    const { container, unmount } = renderChallenge();
    await clickButton(container, "使用备用代码");
    const backupInput = container.querySelector('input[name="backupCode"]') as HTMLInputElement;
    expect(backupInput).not.toBeNull();
    await setInputValue(backupInput, "  ABC-123  ");
    await submitForm(container);
    expect(mockVerifyBackupCode).toHaveBeenCalledTimes(1);
    expect(mockVerifyBackupCode.mock.calls[0]?.[0]).toEqual({ code: "ABC-123" });
    unmount();
  });

  it("验证成功 → 清除方法存储并 navigate 到 redirectTo", async () => {
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["totp"]));
    const { unmount } = renderChallenge();
    await act(async () => {
      totpOptions.onSuccess?.();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });
    expect(sessionStorage.getItem(METHODS_KEY)).toBeNull();
    unmount();
  });

  it("验证失败 → 清空已输入的 code", async () => {
    const { container, unmount } = renderChallenge();
    const input = container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(input, "123456");
    expect(input.value).toBe("123456");
    act(() => {
      totpOptions.onError?.();
    });
    expect(input.value).toBe("");
    unmount();
  });

  it("backupCodes 关闭 → 不渲染'使用备用代码'入口", () => {
    mockUseAuthPlugin.mockReturnValue({ ...defaultPlugin(), backupCodes: false });
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["totp"]));
    const { container, unmount } = renderChallenge();
    expect(container.textContent).not.toContain("使用备用代码");
    unmount();
  });

  it("otp 方法：验证失败（onError）→ 清空已输入的 code", async () => {
    // A-33：仅当服务端启用 otp（假想 email-otp 落地）时，挑战页才渲染邮件码通道
    mockUseAuth.mockReturnValue(defaultAuth(["totp", "otp"]));
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["otp"]));
    const { container, unmount } = renderChallenge();
    await clickButton(container, "发送邮件验证码");
    act(() => {
      sendOtpOptions.onSuccess?.();
    });
    const otpInput = container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement;
    await setInputValue(otpInput, "654321");
    expect(otpInput.value).toBe("654321");
    act(() => {
      otpOptions.onError?.();
    });
    expect((container.querySelector('[data-testid="otp-field-input"]') as HTMLInputElement).value).toBe("");
    unmount();
  });

  it("otp 方法：冷却结束后点击重发 → 再次调用 sendTwoFactorOtp", async () => {
    // A-33：仅当服务端启用 otp（假想 email-otp 落地）时，挑战页才渲染邮件码通道
    mockUseAuth.mockReturnValue(defaultAuth(["totp", "otp"]));
    sessionStorage.setItem(METHODS_KEY, JSON.stringify(["otp", "totp"]));
    const { container, unmount } = renderChallenge();
    await clickButton(container, "使用邮件验证码");
    await clickButton(container, "发送邮件验证码");
    expect(mockSendTwoFactorOtp).toHaveBeenCalledTimes(1);
    act(() => {
      sendOtpOptions.onSuccess?.();
    });
    // 冷却中 resend 禁用；冷却归零后经方法切换触发重渲染，按钮恢复可用
    cooldownSeconds = 0;
    // OTP-only 用户没有 TOTP 注册行 → 不渲染备用码；用验证器/邮件码切换触发重渲染
    await clickButton(container, "使用身份验证器");
    await clickButton(container, "使用邮件验证码");
    const resendButton = [...container.querySelectorAll("button")].find((node) =>
      node.textContent?.includes("重新发送"),
    ) as HTMLButtonElement;
    expect(resendButton).not.toBeUndefined();
    expect(resendButton.disabled).toBe(false);
    await act(async () => {
      resendButton.click();
    });
    expect(mockSendTwoFactorOtp).toHaveBeenCalledTimes(2);
    unmount();
  });
});
