/// <reference lib="dom" />

/**
 * MagicLink 测试。
 *
 * - 渲染标题、邮箱输入与"发送魔法链接"按钮
 * - 提交 → signInMagicLink({ callbackURL, email })；成功后写入 sessionStorage 并跳转 magicLinkSent
 * - socialPosition=top → 社交按钮位于表单之前；bottom（默认）→ 之后
 * - emailAndPassword 开启 → 渲染注册链接
 * - 插件 authButtons 以 view="magicLink" 渲染
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockSignInMagicLink = mock(async (_vars: unknown) => ({}));
const mockAuthButton = mock(() => {});

let emailAndPasswordEnabled = true;
let socialProviders: { provider: string }[] = [];
let authButtons: React.ComponentType<{ view?: string }>[] = [];

const AuthButton = (props: { view?: string }) => {
  mockAuthButton();
  return React.createElement("div", {
    "data-testid": "auth-button",
    "data-view": props.view,
  });
};

// 透传真实导出（additional-field 等消费 useCopyToClipboard），仅覆盖本用例涉及的 hook。
mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    basePaths: { auth: "/auth" },
    baseURL: "https://app.example.com",
    emailAndPassword: { enabled: emailAndPasswordEnabled },
    localization: {
      errors: { generic: "出错了" },
      auth: {
        signIn: "Sign in",
        email: "Email",
        emailPlaceholder: "you@example.com",
        invalidEmail: "Invalid email",
        fieldRequired: "Required",
        or: "Or",
        needToCreateAnAccount: "Need an account?",
        signUp: "Sign up",
      },
    },
    navigate: mockNavigate,
    plugins: [{ id: "test-plugin", authButtons }],
    redirectTo: "/dashboard",
    socialProviders,
    viewPaths: { auth: { signUp: "sign-up" } },
    Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
      React.createElement("a", { href }, children),
  }),
  useAuthPlugin: () => ({
    localization: { sendMagicLink: "Send magic link" },
    viewPaths: { auth: { magicLinkSent: "magic-link-sent" } },
  }),
}));

type SignInMagicLinkOptions = {
  onSuccess?: (data: unknown, variables: { email: string }) => void;
};

// 记录组件传入的回调，命中 onSuccess 才能覆盖"成功后写入 sessionStorage + 跳转"契约
let signInOptions: SignInMagicLinkOptions = {};

mock.module("@better-auth-ui/react/plugins/magic-link", () => ({
  useSignInMagicLink: (_client: unknown, options?: SignInMagicLinkOptions) => {
    signInOptions = options ?? {};
    return {
      mutateAsync: async (variables: { email: string }) => {
        const data = await mockSignInMagicLink(variables);
        signInOptions.onSuccess?.(data, variables);
        return data;
      },
      isPending: false,
    };
  },
}));

mock.module("@tanstack/react-query", () => ({ useIsMutating: () => 0 }));

mock.module("./provider-buttons", () => ({
  ProviderButtons: ({ view }: { view?: string }) =>
    React.createElement("div", { "data-testid": "provider-buttons", "data-view": view }),
}));

const { MagicLink } = await import("./magic-link");
const { MAGIC_LINK_SENT_STORAGE_KEY } = await import("./magic-link-sent");

function render(props: Parameters<typeof MagicLink>[0] = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(MagicLink, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockSignInMagicLink.mockClear();
  signInOptions = {};
  mockAuthButton.mockReset();
  emailAndPasswordEnabled = true;
  socialProviders = [];
  authButtons = [];
  sessionStorage.clear();
  document.body.innerHTML = "";
});

afterEach(() => {
  sessionStorage.clear();
});

describe("MagicLink", () => {
  it("渲染标题、邮箱输入与提交按钮", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("Sign in");
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.textContent).toContain("Send magic link");

    unmount();
  });

  it("提交 → signInMagicLink({ callbackURL, email }) 并跳转 sent 页", async () => {
    const { container, unmount } = render();

    const input = container.querySelector<HTMLInputElement>('input[name="email"]');
    if (!input) throw new Error("email input missing");

    await act(async () => {
      setInputValue(input, "user@example.com");
    });

    const form = container.querySelector("form");
    if (!form) throw new Error("form missing");

    await act(async () => {
      form.requestSubmit();
      await Promise.resolve();
    });

    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      callbackURL: "https://app.example.com/dashboard",
      email: "user@example.com",
    });
    expect(sessionStorage.getItem(MAGIC_LINK_SENT_STORAGE_KEY)).toBe("user@example.com");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/magic-link-sent" });

    unmount();
  });

  it("socialPosition=bottom（默认）：社交按钮在表单之后", () => {
    socialProviders = [{ provider: "github" }];
    const { container, unmount } = render();

    const form = container.querySelector("form");
    const providers = container.querySelector('[data-testid="provider-buttons"]');
    expect(providers).not.toBeNull();
    expect(form?.compareDocumentPosition(providers as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    unmount();
  });

  it("socialPosition=top：社交按钮在表单之前", () => {
    socialProviders = [{ provider: "github" }];
    const { container, unmount } = render({ socialPosition: "top" });

    const form = container.querySelector("form");
    const providers = container.querySelector('[data-testid="provider-buttons"]');
    expect(providers).not.toBeNull();
    expect((providers as Node).compareDocumentPosition(form as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    unmount();
  });

  it("无社交提供方时不渲染分隔符", () => {
    const { container, unmount } = render();
    expect(container.textContent).not.toContain("Or");
    unmount();
  });

  it("emailAndPassword 开启时渲染注册链接", () => {
    const { container, unmount } = render();
    expect(container.textContent).toContain("Need an account?");
    expect(container.querySelector('a[href="/auth/sign-up"]')).not.toBeNull();
    unmount();
  });

  it("emailAndPassword 关闭时不渲染注册链接", () => {
    emailAndPasswordEnabled = false;
    const { container, unmount } = render();
    expect(container.querySelector('a[href="/auth/sign-up"]')).toBeNull();
    unmount();
  });

  it("插件 authButtons 以 view=magicLink 渲染", () => {
    authButtons = [AuthButton];
    const { container, unmount } = render();

    const button = container.querySelector('[data-testid="auth-button"]');
    expect(button?.getAttribute("data-view")).toBe("magicLink");

    unmount();
  });
});
