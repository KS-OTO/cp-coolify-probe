/// <reference lib="dom" />

/**
 * AccountSettings 测试。
 *
 * - UserProfile 始终渲染
 * - emailAndPassword.enabled 时渲染 ChangeEmail
 * - magicLink 插件注册时渲染 ChangeEmail（即使密码登录关闭）
 * - 插件 cardOverrides.account.changeEmail 替换默认 ChangeEmail 卡片
 * - 插件 accountCards 依次渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
}));

mock.module("./user-profile", () => ({
  UserProfile: () => React.createElement("div", { "data-testid": "user-profile" }),
}));

mock.module("./change-email", () => ({
  ChangeEmail: () => React.createElement("div", { "data-testid": "change-email" }),
}));

const { AccountSettings } = await import("./account-settings");

function defaultAuth() {
  return {
    emailAndPassword: { enabled: true },
    plugins: [],
  };
}

function renderAccountSettings() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AccountSettings));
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

describe("AccountSettings", () => {
  it("emailAndPassword 开启 → 渲染 UserProfile 与 ChangeEmail 卡片", () => {
    const { container, unmount } = renderAccountSettings();
    expect(container.querySelector('[data-testid="user-profile"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="change-email"]')).not.toBeNull();
    unmount();
  });

  it("emailAndPassword 关闭且无 magicLink → 不渲染 ChangeEmail", () => {
    mockUseAuth.mockReturnValue({ emailAndPassword: { enabled: false }, plugins: [] });
    const { container, unmount } = renderAccountSettings();
    expect(container.querySelector('[data-testid="user-profile"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="change-email"]')).toBeNull();
    unmount();
  });

  it("emailAndPassword 配置缺失 → 仅渲染 UserProfile", () => {
    mockUseAuth.mockReturnValue({ plugins: [] });
    const { container, unmount } = renderAccountSettings();
    expect(container.querySelector('[data-testid="user-profile"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="change-email"]')).toBeNull();
    unmount();
  });

  it("magicLink 插件注册 → 渲染 ChangeEmail（即使密码登录关闭）", () => {
    mockUseAuth.mockReturnValue({
      emailAndPassword: { enabled: false },
      plugins: [{ id: "magicLink" }],
    });
    const { container, unmount } = renderAccountSettings();
    expect(container.querySelector('[data-testid="change-email"]')).not.toBeNull();
    unmount();
  });

  it("插件 cardOverrides.account.changeEmail → 替换默认 ChangeEmail 卡片", () => {
    mockUseAuth.mockReturnValue({
      emailAndPassword: { enabled: false },
      plugins: [
        {
          id: "emailOtp",
          cardOverrides: {
            account: {
              changeEmail: () => React.createElement("div", { "data-testid": "change-email-override" }),
            },
          },
        },
      ],
    });
    const { container, unmount } = renderAccountSettings();
    expect(container.querySelector('[data-testid="change-email-override"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="change-email"]')).toBeNull();
    unmount();
  });

  it("插件 accountCards 依次渲染（保留插件账户卡插槽）", () => {
    mockUseAuth.mockReturnValue({
      plugins: [
        {
          id: "theme",
          accountCards: [
            () => React.createElement("div", { "data-testid": "account-card-1" }),
            () => React.createElement("div", { "data-testid": "account-card-2" }),
          ],
        },
      ],
    });
    const { container, unmount } = renderAccountSettings();
    expect(container.querySelector('[data-testid="account-card-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="account-card-2"]')).not.toBeNull();
    unmount();
  });
});
