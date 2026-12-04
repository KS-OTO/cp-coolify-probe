/// <reference lib="dom" />

/**
 * SecuritySettings 测试。
 *
 * - emailAndPassword.enabled 时渲染 ChangePassword
 * - socialProviders 非空时渲染 LinkedAccounts；为空时不渲染
 * - ActiveSessions 始终渲染
 * - 插件 securityCards 依次渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
}));

mock.module("./change-password", () => ({
  ChangePassword: () => React.createElement("div", { "data-testid": "change-password" }),
}));

mock.module("./linked-accounts", () => ({
  LinkedAccounts: () => React.createElement("div", { "data-testid": "linked-accounts" }),
}));

mock.module("./active-sessions", () => ({
  ActiveSessions: () => React.createElement("div", { "data-testid": "active-sessions" }),
}));

const { SecuritySettings } = await import("./security-settings");

function defaultAuth() {
  return {
    emailAndPassword: { enabled: true },
    socialProviders: ["github"],
    plugins: [],
  };
}

function renderSecuritySettings() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SecuritySettings));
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
});

describe("SecuritySettings", () => {
  it("密码登录开启 + 有社交提供商 → 渲染三块安全卡片", () => {
    const { container, unmount } = renderSecuritySettings();
    expect(container.querySelector('[data-testid="change-password"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="linked-accounts"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="active-sessions"]')).not.toBeNull();
    unmount();
  });

  it("socialProviders 为空 → 不渲染 LinkedAccounts", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      socialProviders: [],
    });
    const { container, unmount } = renderSecuritySettings();
    expect(container.querySelector('[data-testid="linked-accounts"]')).toBeNull();
    expect(container.querySelector('[data-testid="change-password"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="active-sessions"]')).not.toBeNull();
    unmount();
  });

  it("emailAndPassword 关闭 → 不渲染 ChangePassword", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { enabled: false },
    });
    const { container, unmount } = renderSecuritySettings();
    expect(container.querySelector('[data-testid="change-password"]')).toBeNull();
    expect(container.querySelector('[data-testid="active-sessions"]')).not.toBeNull();
    unmount();
  });

  it("插件 securityCards 依次渲染", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [
        {
          id: "passkey",
          securityCards: [
            () => React.createElement("div", { "data-testid": "security-card-1" }),
            () => React.createElement("div", { "data-testid": "security-card-2" }),
          ],
        },
      ],
    });
    const { container, unmount } = renderSecuritySettings();
    expect(container.querySelector('[data-testid="security-card-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="security-card-2"]')).not.toBeNull();
    unmount();
  });

  it("插件未提供 securityCards → 安全渲染空（?? [] 兜底）", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "bare" }],
    });
    const { container, unmount } = renderSecuritySettings();
    expect(container.querySelector('[data-testid="active-sessions"]')).not.toBeNull();
    expect(container.innerHTML).not.toContain("security-card");
    unmount();
  });
});
