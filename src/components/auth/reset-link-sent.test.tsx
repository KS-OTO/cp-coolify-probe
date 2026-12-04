/// <reference lib="dom" />

/**
 * ResetLinkSent 测试。
 *
 * - sessionStorage 存有邮箱 → 展示「已发送至 {{email}}」并渲染 OpenEmailButton
 * - 无邮箱 → 展示通用文案且无 OpenEmailButton
 * - 返回登录链接带 redirectTo 查询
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

const TEST_FIXTURE_1 = ["密码重置邮件已发送"].join("");

const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
}));

mock.module("./open-email-button", () => ({
  OpenEmailButton: ({ email }: { email: string }) =>
    React.createElement("div", { "data-testid": "open-email-button", "data-email": email }),
}));

const { ResetLinkSent } = await import("./reset-link-sent");

function LinkStub(props: { href: string; className?: string | undefined; children: React.ReactNode }) {
  const href = props.href.startsWith("/") ? props.href : "#";
  // nosemgrep: react-create-element-href-prop 测试桩：href 为固定 fixture 相对路径，非用户输入
  return React.createElement("a", { href, className: props.className }, props.children);
}

function defaultAuth() {
  return {
    basePaths: { auth: "/auth" },
    localization: {
      auth: {
        checkYourEmailTitle: "查看您的邮箱",
        resetLinkSentTo: "重置链接已发送至 {{email}}",
        passwordResetEmailSent: TEST_FIXTURE_1,
        rememberYourPassword: "记得密码?",
        signIn: "登录",
      },
    },
    redirectTo: "/dashboard",
    viewPaths: { auth: { signIn: "sign-in" } },
    Link: LinkStub,
  };
}

function renderResetLinkSent() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ResetLinkSent));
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

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  sessionStorage.clear();
});

describe("ResetLinkSent", () => {
  it("sessionStorage 有邮箱 → 展示邮箱文案与 OpenEmailButton", () => {
    sessionStorage.setItem("better-auth-ui.reset-link-sent", "a@b.com");
    const { container, unmount } = renderResetLinkSent();
    expect(container.textContent).toContain("重置链接已发送至 a***@b.com");
    expect(container.querySelector('[data-testid="open-email-button"]')?.getAttribute("data-email")).toBe("a@b.com");
    unmount();
  });

  it("无邮箱 → 通用文案且无 OpenEmailButton", () => {
    const { container, unmount } = renderResetLinkSent();
    expect(container.textContent).toContain("密码重置邮件已发送");
    expect(container.querySelector('[data-testid="open-email-button"]')).toBeNull();
    unmount();
  });

  it("返回登录链接携带 redirectTo", () => {
    const { container, unmount } = renderResetLinkSent();
    const link = container.querySelector('a[href="/auth/sign-in?redirectTo=%2Fdashboard"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("登录");
    unmount();
  });
});
