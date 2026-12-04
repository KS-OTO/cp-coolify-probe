/// <reference lib="dom" />

/**
 * MagicLinkSent 测试。
 *
 * - 标题 "check your email"
 * - sessionStorage 有邮箱：文案包含该邮箱 + 渲染 OpenEmail 按钮（已知提供方）
 * - 无邮箱：通用提示，无 OpenEmail 按钮
 * - emailAndPassword 开启：渲染注册链接
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

let emailAndPasswordEnabled = true;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    basePaths: { auth: "/auth" },
    emailAndPassword: { enabled: emailAndPasswordEnabled },
    viewPaths: { auth: { signUp: "sign-up" } },
    localization: {
      auth: {
        checkYourEmailTitle: "Check your email",
        needToCreateAnAccount: "Need an account?",
        signUp: "Sign up",
        scanToOpenEmailProvider: "Scan to open {{provider}}",
        openEmailProvider: "Open {{provider}}",
      },
    },
    Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
      React.createElement("a", { href }, children),
  }),
  useAuthPlugin: () => ({
    localization: {
      magicLinkSent: "We sent you a magic link",
      magicLinkSentTo: "We sent a magic link to {{email}}",
    },
  }),
}));

const { MagicLinkSent, MAGIC_LINK_SENT_STORAGE_KEY } = await import("./magic-link-sent");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(MagicLinkSent));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  emailAndPasswordEnabled = true;
  sessionStorage.clear();
  document.body.innerHTML = "";
});

describe("MagicLinkSent", () => {
  it("无存储邮箱：渲染通用提示", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("Check your email");
    expect(container.textContent).toContain("We sent you a magic link");
    expect(container.textContent).not.toContain("We sent a magic link to");
    expect(container.querySelectorAll("button")).toHaveLength(0);

    unmount();
  });

  it("存储 gmail 邮箱：展示该邮箱 + OpenEmail 按钮（点击打开提供方登录页）", () => {
    const openSpy = mock(() => null);
    window.open = openSpy as unknown as typeof window.open;

    sessionStorage.setItem(MAGIC_LINK_SENT_STORAGE_KEY, "user@gmail.com");
    const { container, unmount } = render();

    expect(container.textContent).toContain("We sent a magic link to user@gmail.com");

    const openEmail = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Gmail"),
    );
    expect(openEmail).toBeDefined();
    act(() => openEmail?.click());
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toBe("https://mail.google.com/mail/");

    unmount();
  });

  it("未知邮箱提供方：不渲染 OpenEmail 按钮", () => {
    sessionStorage.setItem(MAGIC_LINK_SENT_STORAGE_KEY, "user@unknown-domain.invalid");
    const { container, unmount } = render();

    expect(container.textContent).toContain("user@unknown-domain.invalid");
    expect(container.querySelectorAll("button")).toHaveLength(0);

    unmount();
  });

  it("emailAndPassword 开启：渲染注册链接；关闭：不渲染", () => {
    const enabled = render();
    expect(enabled.container.querySelector('a[href="/auth/sign-up"]')).not.toBeNull();
    expect(enabled.container.textContent).toContain("Need an account?");
    enabled.unmount();

    emailAndPasswordEnabled = false;
    const disabled = render();
    expect(disabled.container.querySelector('a[href="/auth/sign-up"]')).toBeNull();
    disabled.unmount();
  });
});
