/// <reference lib="dom" />

/**
 * 用户故事：作为设置了用户名的用户，我需要用用户名或邮箱登录同一个表单，
 * 且验证码/2FA/最近登录方式等既有行为不退化。
 *
 * 覆盖：标识输入框与插件文案、含 `@` 走 signIn.email、不含 `@` 走 signIn.username、
 * 成功后续跳（2FA/redirectTo）、邮箱未验证的存储与跳转、错误时清空密码与 fetchOptions。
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

// 动态导入是本文件的必需形态（非风格选择）：
// 1. react-dom/client 必须在 happy-dom 全局注册之后加载；
// 2. 被测组件必须在 mock.module 生效之后加载，否则拿到真实通道。
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockSignInEmail = mock(() => Promise.resolve({}));
const mockSignInUsername = mock(() => Promise.resolve({}));
const mockContinue = mock(() => {});
const mockNavigate = mock(() => {});
const mockResetFetchOptions = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseFetchOptions = mock(() => ({}));
const mockUseIsMutating = mock(() => 0);

let capturedEmailOptions: {
  onError?: (error: unknown) => void;
  onSuccess?: (data: unknown) => void;
} = {};

let capturedUsernameOptions: {
  onError?: (error: unknown) => void;
  onSuccess?: (data: unknown) => void;
} = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useFetchOptions: mockUseFetchOptions,
  useSignInEmail: (_client: unknown, options?: typeof capturedEmailOptions) => {
    capturedEmailOptions = options ?? {};
    return { mutate: mockSignInEmail, mutateAsync: mockSignInEmail, isPending: false };
  },
  AuthPrompts: ({ view }: { view: string }) =>
    React.createElement("div", { "data-testid": "auth-prompts", "data-view": view }),
}));

mock.module("@better-auth-ui/react/plugins/username", () => ({
  useSignInUsername: (_client: unknown, options?: typeof capturedUsernameOptions) => {
    capturedUsernameOptions = options ?? {};
    return { mutate: mockSignInUsername, mutateAsync: mockSignInUsername, isPending: false };
  },
}));

mock.module("@tanstack/react-query", () => ({
  useIsMutating: mockUseIsMutating,
}));

mock.module("@/lib/auth/use-sign-in-continuation", () => ({
  useSignInContinuation: () => mockContinue,
}));

mock.module("../provider-buttons", () => ({
  ProviderButtons: (props: { socialLayout?: string; view?: string }) =>
    React.createElement("div", {
      "data-testid": "provider-buttons",
      "data-view": props.view,
      "data-layout": props.socialLayout ?? "",
    }),
}));

mock.module("../last-login-method/last-used-badge", () => ({
  LastUsedBadge: ({ method }: { method: string | string[] }) =>
    React.createElement("span", {
      "data-testid": "last-used-badge",
      "data-method": Array.isArray(method) ? method.join(",") : method,
    }),
}));

// 被测组件需在 mock.module 之后导入（见上方动态导入说明）。
const { SignInUsername } = await import("./sign-in-username");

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
    plugins: [
      {
        id: "username",
        localization: {
          username: "用户名",
          usernameOrEmailPlaceholder: "用户名或邮箱",
        },
      },
    ],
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

function renderSignIn() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SignInUsername));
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

/** 填入标识与密码后提交 */
async function signIn(container: HTMLElement, identifier: string) {
  setInputValue(container.querySelector('input[name="identifier"]') as HTMLInputElement, identifier);
  setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "{{SECRET_vn2fd81q}}");
  await submitForm(container);
}

beforeEach(() => {
  mockSignInEmail.mockReset();
  mockSignInEmail.mockImplementation(() => Promise.resolve({}));
  mockSignInUsername.mockReset();
  mockSignInUsername.mockImplementation(() => Promise.resolve({}));
  mockContinue.mockReset();
  mockNavigate.mockReset();
  mockResetFetchOptions.mockReset();
  mockUseFetchOptions.mockReset();
  mockUseIsMutating.mockReset();
  mockUseIsMutating.mockReturnValue(0);
  capturedEmailOptions = {};
  capturedUsernameOptions = {};
  mockUseFetchOptions.mockReturnValue({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
  });
  mockUseAuth.mockReturnValue(defaultAuth());
  sessionStorage.clear();
});

describe("SignInUsername", () => {
  it("渲染「用户名或邮箱」标识输入框、密码与注册链接", () => {
    const { container, unmount } = renderSignIn();

    expect(container.querySelector('[data-testid="auth-prompts"]')?.getAttribute("data-view")).toBe("signIn");
    expect(container.textContent).toContain("用户名");
    expect((container.querySelector('input[name="identifier"]') as HTMLInputElement).placeholder).toBe("用户名或邮箱");
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    expect(container.querySelector('a[href="/auth/sign-up"]')?.textContent).toContain("注册");
    unmount();
  });

  it("最近登录方式徽标覆盖 email 与 username 两种通道", () => {
    const { container, unmount } = renderSignIn();
    expect(container.querySelector('[data-testid="last-used-badge"]')?.getAttribute("data-method")).toBe(
      "email,username",
    );
    unmount();
  });

  it("含 @ 的标识走 signIn.email", async () => {
    const { container, unmount } = renderSignIn();
    await signIn(container, "a@b.com");

    expect(mockSignInEmail).toHaveBeenCalledTimes(1);
    expect(mockSignInUsername).not.toHaveBeenCalled();
    const arg = mockSignInEmail.mock.calls[0]?.[0] as unknown as Record<string, unknown>;
    expect(arg.email).toBe("a@b.com");
    expect(arg.password).toBe("{{SECRET_vn2fd81q}}");
    expect(arg.fetchOptions).toEqual({ headers: { "x-test": "1" } });
    unmount();
  });

  it("不含 @ 的标识走 signIn.username（首尾空白被裁剪）", async () => {
    const { container, unmount } = renderSignIn();
    await signIn(container, "  alice_01  ");

    expect(mockSignInUsername).toHaveBeenCalledTimes(1);
    expect(mockSignInEmail).not.toHaveBeenCalled();
    const arg = mockSignInUsername.mock.calls[0]?.[0] as unknown as Record<string, unknown>;
    expect(arg.username).toBe("alice_01");
    unmount();
  });

  it("成功回调交给 2FA/重定向续跳", () => {
    const { unmount } = renderSignIn();
    act(() => {
      capturedEmailOptions.onSuccess?.({});
      capturedUsernameOptions.onSuccess?.({});
    });
    expect(mockContinue).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("邮箱未验证 → 记录标识并跳验证页", async () => {
    mockSignInEmail.mockImplementation(() => Promise.reject({ error: { code: "EMAIL_NOT_VERIFIED" } }));
    const { container, unmount } = renderSignIn();
    await signIn(container, "a@b.com");

    expect(sessionStorage.getItem("better-auth-ui.verify-email")).toBe("a@b.com");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/verify-email?redirectTo=%2Fdashboard" });
    unmount();
  });

  it("错误回调清空密码并重置 fetchOptions", () => {
    const { unmount } = renderSignIn();
    act(() => {
      capturedEmailOptions.onError?.({ error: { code: "INVALID" } });
      capturedUsernameOptions.onError?.({ error: { code: "INVALID" } });
    });
    expect(mockResetFetchOptions).toHaveBeenCalledTimes(2);
    unmount();
  });
});
