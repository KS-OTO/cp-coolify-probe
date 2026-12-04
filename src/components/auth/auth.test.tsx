/// <reference lib="dom" />

/**
 * Auth 视图路由器测试。
 *
 * - view / path 解析到内建视图
 * - plugin views.auth 覆盖内建视图（第一个注册生效）
 * - plugin 引入的新 path（如 magicLink）解析
 * - password 认证关闭时 password-only 视图重定向到 signIn
 * - plugin fallbackViews.auth.signIn 兜底渲染
 * - 未知 view / 缺少 view+path 抛错
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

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

const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}) as never);

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
}));

function viewStub(testId: string) {
  return (props: Record<string, unknown>) =>
    React.createElement("div", { "data-testid": testId, "data-props": JSON.stringify(props ?? {}) });
}

mock.module("./auth-redirect", () => ({ AuthRedirect: viewStub("view-redirect") }));
mock.module("./forgot-password", () => ({ ForgotPassword: viewStub("view-forgot-password") }));
mock.module("./reset-link-sent", () => ({ ResetLinkSent: viewStub("view-reset-link-sent") }));
mock.module("./reset-password", () => ({ ResetPassword: viewStub("view-reset-password") }));
mock.module("./sign-in", () => ({ SignIn: viewStub("view-sign-in") }));
mock.module("./sign-out", () => ({ SignOut: viewStub("view-sign-out") }));
mock.module("./sign-up", () => ({ SignUp: viewStub("view-sign-up") }));
mock.module("./verify-email", () => ({ VerifyEmail: viewStub("view-verify-email") }));

const { Auth } = await import("./auth");

function defaultAuth() {
  return {
    basePaths: { auth: "/auth" },
    emailAndPassword: { enabled: true },
    plugins: [],
    viewPaths: {
      auth: {
        signIn: "sign-in",
        signUp: "sign-up",
        forgotPassword: "forgot-password",
        resetPassword: "reset-password",
        resetLinkSent: "reset-link-sent",
        redirect: "redirect",
        signOut: "sign-out",
        verifyEmail: "verify-email",
      },
    },
    navigate: mockNavigate,
  };
}

function renderAuth(props: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let thrown: unknown;
  try {
    act(() => {
      root.render(React.createElement(Auth, props));
    });
  } catch (error) {
    thrown = error;
  }
  return {
    container,
    thrown,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
});

describe("Auth（视图解析）", () => {
  it("view 直接解析到内建视图", () => {
    const { container, unmount } = renderAuth({ view: "signIn" });
    expect(container.querySelector('[data-testid="view-sign-in"]')).not.toBeNull();
    unmount();
  });

  it("path 匹配 viewPaths.auth 解析视图", () => {
    const { container, unmount } = renderAuth({ path: "sign-up" });
    expect(container.querySelector('[data-testid="view-sign-up"]')).not.toBeNull();
    unmount();
  });

  it("同时缺少 view 与 path 时抛错", () => {
    const { thrown, unmount } = renderAuth({});
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain("Either `view` or `path` must be provided");
    unmount();
  });

  it("未知 view 抛错并列出合法视图", () => {
    const { thrown, unmount } = renderAuth({ view: "bogus" as never });
    expect((thrown as Error).message).toContain('Unknown view "bogus"');
    expect((thrown as Error).message).toContain("signIn");
    unmount();
  });

  it("plugin views.auth 覆盖内建视图并透传 props", () => {
    const PluginView = viewStub("plugin-sign-in");
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "p1", views: { auth: { signIn: PluginView } } }],
    });
    const { container, unmount } = renderAuth({ view: "signIn", className: "x", socialLayout: "grid" });
    const el = container.querySelector('[data-testid="plugin-sign-in"]');
    expect(el).not.toBeNull();
    const props = JSON.parse(el?.getAttribute("data-props") ?? "{}");
    expect(props.className).toBe("x");
    expect(props.socialLayout).toBe("grid");
    unmount();
  });

  it("plugin 引入的新 path（viewPaths.auth.magicLink）解析到 plugin 视图", () => {
    const MagicLinkView = viewStub("magic-link-view");
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [
        {
          id: "magicLink",
          viewPaths: { auth: { magicLink: "magic-link" } },
          views: { auth: { magicLink: MagicLinkView } },
        },
      ],
    });
    const { container, unmount } = renderAuth({ path: "magic-link" });
    expect(container.querySelector('[data-testid="magic-link-view"]')).not.toBeNull();
    unmount();
  });

  it("password 认证关闭时 password-only 视图重定向到 signIn", () => {
    mockUseAuth.mockReturnValue({ ...defaultAuth(), emailAndPassword: { enabled: false } });
    const { container, unmount } = renderAuth({ view: "signUp" });
    expect(container.textContent).toBe("");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
    unmount();
  });

  it("password 认证关闭时 signIn 走 plugin fallbackViews", () => {
    const Fallback = viewStub("fallback-sign-in");
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { enabled: false },
      plugins: [{ id: "magicLink", fallbackViews: { auth: { signIn: Fallback } } }],
    });
    const { container, unmount } = renderAuth({ view: "signIn" });
    expect(container.querySelector('[data-testid="fallback-sign-in"]')).not.toBeNull();
    unmount();
  });
});
