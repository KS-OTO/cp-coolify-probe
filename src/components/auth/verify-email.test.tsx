/// <reference lib="dom" />

/**
 * VerifyEmail 测试。
 *
 * 用户故事（A-38 + A-01 + A-41）：
 * - sessionStorage 有邮箱 → 显示目标邮箱 + 「打开邮箱」+ 冷却中禁用的重发按钮；
 * - 无 sessionStorage 但 URL 带 `?email=` → 兜底回填并展示目标邮箱；
 * - 两者都没有 → 渲染邮箱补录输入框，可自助输入并重发（非法格式拦截、不发请求）；
 * - 邮件投递能力不可用 → 显示诚实说明，不假装邮件已在路上；
 * - 冷却倒计时递减；冷却结束后点击 → sendVerificationEmail 携带 email 与 callbackURL。
 */
import { beforeEach, describe, expect, it, jest, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockMutate = mock(() => {});
const mockToastSuccess = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSendVerificationEmail = mock(() => ({ mutate: mockMutate, isPending: false }));

let capturedOptions: { onSuccess?: () => void } = {};

/** auth-flows 字典桩（三语由 content.test.ts 校验，此处只保证键存在） */
const FLOW_COPY: Record<string, string> = {
  "verifyEmail.sentTo": "验证邮件已发送至 {{email}}",
  "verifyEmail.manualLabel": "没收到？输入邮箱地址后可重新发送",
  "verifyEmail.manualPlaceholder": "m@example.com",
  "verifyEmail.send": "发送验证邮件",
  "verifyEmail.deliveryUnavailable": "邮件投递通道当前不可用，验证邮件可能无法送达。",
};

mock.module("next-intlayer", () => ({
  useIntlayer: () => FLOW_COPY,
  useLocale: () => ({ locale: "zh-CN" }),
}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSendVerificationEmail: mockUseSendVerificationEmail,
}));

mock.module("sonner", () => ({
  toast: { error: mock(() => {}), success: mockToastSuccess },
}));

mock.module("./open-email-button", () => ({
  OpenEmailButton: ({ email }: { email: string }) =>
    React.createElement("div", { "data-testid": "open-email-button", "data-email": email }),
}));

const { VerifyEmail, VERIFY_EMAIL_STORAGE_KEY } = await import("./verify-email");

function LinkStub(props: { href: string; className?: string | undefined; children: React.ReactNode }) {
  const href = props.href.startsWith("/") ? props.href : "#";
  // nosemgrep: react-create-element-href-prop 测试桩：href 为固定 fixture 相对路径，非用户输入
  return React.createElement("a", { href, className: props.className }, props.children);
}

/**
 * 构造 `useAuth` 返回值。
 *
 * @param capabilities - 覆盖默认能力面（默认邮件可投递）
 * @returns useAuth 桩返回值
 */
function defaultAuth(capabilities?: Record<string, boolean>) {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    baseURL: "http://localhost:3000",
    capabilities: {
      emailDeliveryReady: true,
      emailVerificationRequired: true,
      magicLinkEnabled: true,
      deleteVerificationEnabled: true,
      changeEmailEnabled: true,
      twoFactorMethods: ["totp"],
      rememberMe: false,
      ...capabilities,
    },
    localization: {
      auth: {
        verifyEmail: "验证邮箱",
        checkYourEmail: "请检查邮箱中的验证链接",
        resend: "重新发送",
        resendIn: "{{seconds}} 秒后可重发",
        alreadyVerifiedYourEmail: "已经验证过邮箱?",
        signIn: "登录",
        verificationEmailSent: "验证邮件已发送",
        fieldRequired: "此字段为必填项",
      },
    },
    redirectTo: "/dashboard",
    viewPaths: { auth: { signIn: "sign-in" } },
    Link: LinkStub,
  };
}

/**
 * 渲染验证邮箱卡片。
 *
 * @returns container 与 unmount
 */
function renderVerifyEmail() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(VerifyEmail));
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

/** React 受控输入：必须经原生 value setter 派生 change（happy-dom 直改 .value 不触发 onChange） */
function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  mockMutate.mockReset();
  mockToastSuccess.mockReset();
  mockUseSendVerificationEmail.mockReset();
  capturedOptions = {};
  mockUseSendVerificationEmail.mockImplementation((_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutate: mockMutate, isPending: false };
  });
  mockUseAuth.mockReturnValue(defaultAuth());
  sessionStorage.clear();
  window.history.replaceState({}, "", "/auth/verify-email");
});

describe("VerifyEmail", () => {
  it("sessionStorage 有邮箱 → 目标邮箱文案 + OpenEmailButton + 冷却中禁用的 resend 按钮", () => {
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "a@b.com");
    const { container, unmount } = renderVerifyEmail();
    expect(container.textContent).toContain("验证邮件已发送至 a***@b.com");
    expect(container.querySelector('[data-testid="open-email-button"]')?.getAttribute("data-email")).toBe("a@b.com");
    const resend = container.querySelector('button[type="button"]') as HTMLButtonElement;
    expect(resend.textContent).toContain("60");
    expect(resend.disabled).toBe(true);
    unmount();
  });

  it("无 sessionStorage 但 URL 带 ?email= → 兜底回填目标邮箱并写入 sessionStorage", () => {
    window.history.replaceState({}, "", "/auth/verify-email?email=deep%40link.dev");
    const { container, unmount } = renderVerifyEmail();
    expect(container.textContent).toContain("验证邮件已发送至 d***@link.dev");
    expect(sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY)).toBe("deep@link.dev");
    unmount();
  });

  it("URL 带非法 ?email= → 忽略并回退补录态", () => {
    window.history.replaceState({}, "", "/auth/verify-email?email=not-an-email");
    const { container, unmount } = renderVerifyEmail();
    expect(container.querySelector("#verify-email-manual")).toBeTruthy();
    unmount();
  });

  it("两者皆无 → 渲染邮箱补录输入框与发送按钮（A-38 死态修复）", () => {
    const { container, unmount } = renderVerifyEmail();
    expect(container.querySelector("#verify-email-manual")).toBeTruthy();
    expect(container.querySelector('[data-testid="open-email-button"]')).toBeNull();
    const send = [...container.querySelectorAll('button[type="button"]')].pop() as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    unmount();
  });

  it("补录合法邮箱并点击发送 → 写 sessionStorage + mutate 携带 email/callbackURL", () => {
    const { container, unmount } = renderVerifyEmail();
    const input = container.querySelector("#verify-email-manual") as HTMLInputElement;
    setInputValue(input, "fill@in.dev");
    const send = [...container.querySelectorAll('button[type="button"]')].pop() as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    act(() => {
      send.click();
    });
    expect(sessionStorage.getItem(VERIFY_EMAIL_STORAGE_KEY)).toBe("fill@in.dev");
    expect(mockMutate).toHaveBeenCalledWith({
      email: "fill@in.dev",
      callbackURL: "http://localhost:3000/dashboard",
    });
    unmount();
  });

  it("补录非法邮箱 → 字段级报错，不发请求", () => {
    const { container, unmount } = renderVerifyEmail();
    const input = container.querySelector("#verify-email-manual") as HTMLInputElement;
    setInputValue(input, "bad");
    const send = [...container.querySelectorAll('button[type="button"]')].pop() as HTMLButtonElement;
    act(() => {
      send.click();
    });
    expect(mockMutate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("没收到？输入邮箱地址后可重新发送");
    unmount();
  });

  it("邮件投递能力不可用 → 显示诚实说明（不假装邮件已在路上）", () => {
    mockUseAuth.mockReturnValue(defaultAuth({ emailDeliveryReady: false }));
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "a@b.com");
    const { container, unmount } = renderVerifyEmail();
    expect(container.textContent).toContain("邮件投递通道当前不可用");
    unmount();
  });

  it("能力未注入（undefined）→ 不渲染能力告警", () => {
    mockUseAuth.mockReturnValue({ ...defaultAuth(), capabilities: undefined });
    sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "a@b.com");
    const { container, unmount } = renderVerifyEmail();
    expect(container.textContent).not.toContain("邮件投递通道当前不可用");
    unmount();
  });

  it("onSuccess → toast.success 提示已发送", () => {
    const { unmount } = renderVerifyEmail();
    act(() => {
      capturedOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("验证邮件已发送");
    unmount();
  });

  it("渲染返回登录链接", () => {
    const { container, unmount } = renderVerifyEmail();
    expect(container.querySelector('a[href="/auth/sign-in"]')?.textContent).toContain("登录");
    unmount();
  });

  it("冷却倒计时随秒递减（interval 回调）", async () => {
    jest.useFakeTimers();
    try {
      sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "a@b.com");
      const { container, unmount } = renderVerifyEmail();
      expect(container.querySelector('button[type="button"]')?.textContent).toContain("60");
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(container.querySelector('button[type="button"]')?.textContent).toContain("59");
      unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it("冷却结束后点击 resend → mutate 携带 email 与 callbackURL", async () => {
    jest.useFakeTimers();
    try {
      sessionStorage.setItem(VERIFY_EMAIL_STORAGE_KEY, "a@b.com");
      const { container, unmount } = renderVerifyEmail();
      act(() => {
        jest.advanceTimersByTime(60_000);
      });
      const resend = container.querySelector('button[type="button"]') as HTMLButtonElement;
      expect(resend.disabled).toBe(false);
      expect(resend.textContent).toContain("重新发送");
      act(() => {
        resend.click();
      });
      expect(mockMutate).toHaveBeenCalledWith({
        email: "a@b.com",
        callbackURL: "http://localhost:3000/dashboard",
      });
      unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it("无邮箱时不启动冷却（空 email 不渲染倒计时）", () => {
    jest.useFakeTimers();
    try {
      const { container, unmount } = renderVerifyEmail();
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(container.textContent).not.toContain("秒后可重发");
      unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it("补录输入框回车等价于点击发送", () => {
    const { container, unmount } = renderVerifyEmail();
    const input = container.querySelector("#verify-email-manual") as HTMLInputElement;
    setInputValue(input, "enter@key.dev");
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(mockMutate).toHaveBeenCalledWith({
      email: "enter@key.dev",
      callbackURL: "http://localhost:3000/dashboard",
    });
    unmount();
  });
});
