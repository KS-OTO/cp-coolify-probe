/// <reference lib="dom" />

/**
 * SignIn 测试。
 *
 * - 渲染标题/邮箱/密码输入/提交按钮/注册链接
 * - 提交 → useSignInEmail.mutate({ email, password, rememberMe?, fetchOptions })
 * - 密码可见性切换；rememberMe 开关
 * - 插件 authButtons 渲染（view=signIn）
 * - socialPosition=top 时 ProviderButtons 在上方；默认 bottom
 * - EMAIL_NOT_VERIFIED onError → sessionStorage + navigate 到 verifyEmail
 * - onSuccess → useSignInContinuation(data)
 * - emailAndPassword 关闭时不渲染表单；captcha 插件渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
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
const mockContinue = mock(() => {});
const mockNavigate = mock(() => {});
const mockResetFetchOptions = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseFetchOptions = mock(() => ({}));
const mockUseSignInEmail = mock(() => ({ mutate: mockMutate, isPending: false }));
const mockUseIsMutating = mock(() => 0);

let capturedOptions: {
  onError?: (error: { error?: { code?: string } }, vars: { email: string }) => void;
  onSuccess?: (data: unknown) => void;
} = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useFetchOptions: mockUseFetchOptions,
  useSignInEmail: mockUseSignInEmail,
  AuthPrompts: ({ view }: { view: string }) =>
    React.createElement("div", { "data-testid": "auth-prompts", "data-view": view }),
}));

mock.module("@tanstack/react-query", () => ({
  useIsMutating: mockUseIsMutating,
}));

mock.module("@/lib/auth/use-sign-in-continuation", () => ({
  useSignInContinuation: () => mockContinue,
}));

mock.module("./provider-buttons", () => ({
  ProviderButtons: (props: { socialLayout?: string; view?: string }) =>
    React.createElement("div", {
      "data-testid": "provider-buttons",
      "data-view": props.view,
      "data-layout": props.socialLayout ?? "",
    }),
}));

mock.module("./last-login-method/last-used-badge", () => ({
  LastUsedBadge: ({ method }: { method: string }) =>
    React.createElement("span", { "data-testid": "last-used-badge", "data-method": method }),
}));

const { SignIn } = await import("./sign-in");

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
      rememberMe: false,
      forgotPassword: true,
      minPasswordLength: 8,
      maxPasswordLength: 64,
    },
    localization: {
      errors: { generic: "出错了" },
      auth: {
        signIn: "登录",
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "必填",
        invalidEmail: "无效邮箱",
        password: "密码",
        passwordPlaceholder: "输入密码",
        showPassword: "显示密码",
        hidePassword: "隐藏密码",
        tooShort: "过短，最少 {{min}} 位",
        tooLong: "过长，最多 {{max}} 位",
        rememberMe: "记住我",
        or: "或",
        forgotPasswordLink: "忘记密码?",
        needToCreateAnAccount: "还没有账号?",
        signUp: "注册",
      },
    },
    plugins: [],
    socialProviders: [],
    redirectTo: "/dashboard",
    viewPaths: {
      auth: {
        signIn: "sign-in",
        signUp: "sign-up",
        verifyEmail: "verify-email",
        forgotPassword: "forgot-password",
      },
    },
    navigate: mockNavigate,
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

function renderSignIn(props?: { className?: string | undefined; socialLayout?: string; socialPosition?: string }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SignIn, props));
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
  mockContinue.mockReset();
  mockNavigate.mockReset();
  mockResetFetchOptions.mockReset();
  mockUseFetchOptions.mockReset();
  mockUseSignInEmail.mockReset();
  mockUseIsMutating.mockReset();
  mockUseIsMutating.mockReturnValue(0);
  capturedOptions = {};
  mockUseFetchOptions.mockReturnValue({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
  });
  mockUseSignInEmail.mockImplementation((_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutate: mockMutate, mutateAsync: mockMutate, isPending: false };
  });
  mockUseAuth.mockReturnValue(defaultAuth());
  sessionStorage.clear();
});

describe("SignIn", () => {
  it("渲染标题、输入框、提交按钮与注册链接", () => {
    const { container, unmount } = renderSignIn();
    expect(container.querySelector('[data-testid="auth-prompts"]')?.getAttribute("data-view")).toBe("signIn");
    expect(container.textContent).toContain("登录");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("登录");
    expect(container.querySelector('a[href="/auth/sign-up"]')?.textContent).toContain("注册");
    unmount();
  });

  it("提交 → mutateAsync 携带 email/password/fetchOptions", async () => {
    const { container, unmount } = renderSignIn();
    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "a@b.com");
    setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "pass1234");
    await submitForm(container);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const arg = mockMutate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.email).toBe("a@b.com");
    expect(arg.password).toBe("pass1234");
    expect(arg.fetchOptions).toEqual({ headers: { "x-test": "1" } });
    expect("rememberMe" in arg).toBe(false);
    unmount();
  });

  it("密码可见性切换", () => {
    const { container, unmount } = renderSignIn();
    const passwordInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    expect(passwordInput.type).toBe("password");
    const toggle = container.querySelector('button[aria-label="显示密码"]') as HTMLButtonElement;
    act(() => {
      toggle.click();
    });
    expect((container.querySelector('input[name="password"]') as HTMLInputElement).type).toBe("text");
    unmount();
  });

  it("rememberMe 开启且勾选 → mutate 携带 rememberMe: true", async () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { ...defaultAuth().emailAndPassword, rememberMe: true },
    });
    const { container, unmount } = renderSignIn();
    expect(container.querySelector('[data-slot="checkbox"]')).not.toBeNull();
    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "a@b.com");
    setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "pass1234");
    const rememberMe = container.querySelector('[data-slot="checkbox"]') as HTMLElement;
    act(() => {
      rememberMe.click();
    });
    await submitForm(container);
    const mutateArgs = mockMutate.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(mutateArgs?.rememberMe).toBe(true);
    unmount();
  });

  it("插件 authButtons 渲染并接收 view=signIn", () => {
    const AuthButton = ({ view }: { view: string }) =>
      React.createElement("span", { "data-testid": "auth-button", "data-view": view });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "passkey", authButtons: [AuthButton] }],
    });
    const { container, unmount } = renderSignIn();
    const buttons = container.querySelectorAll('[data-testid="auth-button"]');
    expect(buttons.length).toBe(1);
    expect(buttons[0]?.getAttribute("data-view")).toBe("signIn");
    unmount();
  });

  it("socialPosition=top → ProviderButtons 渲染在分隔符之前（上方）", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      socialProviders: ["google", "github"],
    });
    const { container, unmount } = renderSignIn({ socialPosition: "top" });
    const providerButtons = container.querySelector('[data-testid="provider-buttons"]');
    const separator = container.querySelector('[data-slot="field-separator"]');
    expect(providerButtons).not.toBeNull();
    expect(
      (providerButtons as HTMLElement).compareDocumentPosition(separator as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    unmount();
  });

  it("默认 bottom → ProviderButtons 在分隔符之后（下方）", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      socialProviders: ["google"],
    });
    const { container, unmount } = renderSignIn();
    const providerButtons = container.querySelector('[data-testid="provider-buttons"]');
    const separator = container.querySelector('[data-slot="field-separator"]');
    expect(providerButtons).not.toBeNull();
    expect(
      (providerButtons as HTMLElement).compareDocumentPosition(separator as Node) & Node.DOCUMENT_POSITION_PRECEDING,
    ).not.toBe(0);
    unmount();
  });

  it("emailAndPassword 关闭 → 不渲染表单但渲染 ProviderButtons", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { enabled: false },
      socialProviders: ["google"],
    });
    const { container, unmount } = renderSignIn();
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector('[data-testid="provider-buttons"]')).not.toBeNull();
    expect(container.querySelector('a[href="/auth/sign-up"]')).toBeNull();
    unmount();
  });

  it("关闭注册（capabilities.allowRegistration=false）→ 隐藏注册入口文案与链接", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      capabilities: { allowRegistration: false },
    });
    const { container, unmount } = renderSignIn();
    expect(container.querySelector('a[href="/auth/sign-up"]')).toBeNull();
    expect(container.textContent).not.toContain("还没有账号?");
    unmount();
  });

  it("密码登录关闭 → 不渲染表单，但插件登录按钮仍渲染", () => {
    const AuthButton = ({ view }: { view: string }) =>
      React.createElement("span", { "data-testid": "auth-button", "data-view": view });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { enabled: false },
      plugins: [{ id: "magic-link", authButtons: [AuthButton] }],
    });
    const { container, unmount } = renderSignIn();
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelectorAll('[data-testid="auth-button"]').length).toBe(1);
    unmount();
  });

  it("captcha 插件渲染验证码组件", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "turnstile", captchaComponent: React.createElement("div", { "data-testid": "captcha" }) }],
    });
    const { container, unmount } = renderSignIn();
    expect(container.querySelector('[data-testid="captcha"]')).not.toBeNull();
    unmount();
  });

  it("EMAIL_NOT_VERIFIED onError → 存 sessionStorage 并导航到 verifyEmail", () => {
    const { unmount } = renderSignIn();
    act(() => {
      capturedOptions.onError?.({ error: { code: "EMAIL_NOT_VERIFIED" } }, { email: "a@b.com" });
    });
    expect(sessionStorage.getItem("better-auth-ui.verify-email")).toBe("a@b.com");
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/auth/verify-email?redirectTo=%2Fdashboard",
    });
    expect(mockResetFetchOptions).toHaveBeenCalled();
    unmount();
  });

  it("onSuccess → 调用 useSignInContinuation", () => {
    const { unmount } = renderSignIn();
    const data = { user: { id: "u1" } };
    act(() => {
      capturedOptions.onSuccess?.(data);
    });
    expect(mockContinue).toHaveBeenCalledWith(data);
    unmount();
  });

  it("渲染忘记密码链接与 email 徽标", () => {
    const { container, unmount } = renderSignIn();
    expect(container.querySelector('a[href="/auth/forgot-password"]')).not.toBeNull();
    const badge = container.querySelector('[data-testid="last-used-badge"]');
    expect(badge?.getAttribute("data-method")).toBe("email");
    unmount();
  });
});
