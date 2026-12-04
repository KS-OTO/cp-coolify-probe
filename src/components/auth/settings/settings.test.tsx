/// <reference lib="dom" />

/**
 * Settings 测试。
 *
 * - view 显式指定时激活对应面板；path 通过 viewPaths.settings 路由段解析
 * - view 优先于 path；两者都缺省时抛错
 * - 未知 path 抛错并列出合法路径
 * - 渲染账户/安全导航 Tabs 与插件 settingsTabs 标签
 * - 点击 TabsTrigger → navigate 到 basePaths.settings 下的路由
 * - hideNav 隐藏导航栏；useAuthenticate(authClient) 挂载认证
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseAuthenticate = mock(() => {});

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useAuthenticate: mockUseAuthenticate,
}));

mock.module("./account/account-settings", () => ({
  AccountSettings: () => React.createElement("div", { "data-testid": "account-settings" }),
}));

mock.module("./security/security-settings", () => ({
  SecuritySettings: () => React.createElement("div", { "data-testid": "security-settings" }),
}));

const { Settings } = await import("./settings");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    localization: {
      settings: { settings: "设置", account: "账户", security: "安全" },
    },
    viewPaths: {
      settings: { account: "account", security: "security" },
    },
    plugins: [],
    navigate: mockNavigate,
  };
}

function renderSettings(props: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container, {
    onUncaughtError: () => {},
  });
  act(() => {
    root.render(React.createElement(Settings, props));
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

/** 指定面板所在的 TabsContent 是否可见（Radix 以 hidden 属性隐藏非激活面板）。 */
function panelVisible(container: HTMLElement, testid: string) {
  const el = container.querySelector(`[data-testid="${testid}"]`);
  const content = el?.closest('[data-slot="tabs-content"]');
  return content ? !(content as HTMLElement).hidden : false;
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseAuthenticate.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
});

describe("Settings", () => {
  it("view=account 激活账户面板、渲染导航，并挂载 useAuthenticate", () => {
    const { container, unmount } = renderSettings({ view: "account" });
    expect(panelVisible(container, "account-settings")).toBe(true);
    expect(panelVisible(container, "security-settings")).toBe(false);
    expect(container.querySelector('[data-slot="tabs-list"]')?.getAttribute("aria-label")).toBe("设置");
    expect(container.textContent).toContain("账户");
    expect(container.textContent).toContain("安全");
    expect(mockUseAuthenticate.mock.calls.length).toBeGreaterThan(0);
    expect(mockUseAuthenticate.mock.calls[0]?.[0]).toEqual({ id: "client" });
    unmount();
  });

  it("view=security 激活安全面板", () => {
    const { container, unmount } = renderSettings({ view: "security" });
    expect(panelVisible(container, "security-settings")).toBe(true);
    expect(panelVisible(container, "account-settings")).toBe(false);
    unmount();
  });

  it("path 解析 viewPaths.settings 路由段并激活对应面板", () => {
    const { container, unmount } = renderSettings({ path: "account" });
    expect(panelVisible(container, "account-settings")).toBe(true);
    expect(panelVisible(container, "security-settings")).toBe(false);
    unmount();
  });

  it("view 优先于 path", () => {
    const { container, unmount } = renderSettings({ view: "security", path: "account" });
    expect(panelVisible(container, "security-settings")).toBe(true);
    expect(panelVisible(container, "account-settings")).toBe(false);
    unmount();
  });

  it("无 view/path 时抛错", () => {
    expect(() => renderSettings({})).toThrow("[Better Auth UI] Either `view` or `path` must be provided");
  });

  it("未知 path 抛错并列出合法路径", () => {
    expect(() => renderSettings({ path: "nope" })).toThrow('[Better Auth UI] Unknown settings path "nope"');
    let thrown: unknown;
    try {
      renderSettings({ path: "nope" });
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toContain("account, security");
  });

  it("未知 path 且存在插件 → 错误信息同时列出插件路由段", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [
        {
          id: "passkey",
          viewPaths: { settings: { passkeys: "passkeys" } },
        },
      ],
    });
    let thrown: unknown;
    try {
      renderSettings({ path: "nope" });
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toContain("account, security");
    expect(String(thrown)).toContain("passkeys");
  });

  it("hideNav 隐藏导航栏", () => {
    const { container, unmount } = renderSettings({ view: "account", hideNav: true });
    const tabsList = container.querySelector('[data-slot="tabs-list"]');
    expect(tabsList?.parentElement?.className).toContain("hidden");
    unmount();
  });

  it("点击账户 TabsTrigger → navigate 到 basePaths.settings 路由", () => {
    const { container, unmount } = renderSettings({ view: "account" });
    const triggers = container.querySelectorAll('[data-slot="tabs-trigger"]');
    act(() => {
      (triggers[0] as HTMLElement).click();
    });
    expect(mockNavigate.mock.calls[0]?.[0]).toEqual({
      to: "/dashboard/settings/account",
    });
    unmount();
  });

  it("点击安全 TabsTrigger → navigate 到 security 路由", () => {
    const { container, unmount } = renderSettings({ view: "account" });
    const triggers = container.querySelectorAll('[data-slot="tabs-trigger"]');
    act(() => {
      (triggers[1] as HTMLElement).click();
    });
    expect(mockNavigate.mock.calls[0]?.[0]).toEqual({
      to: "/dashboard/settings/security",
    });
    unmount();
  });

  it("点击插件 settingsTabs TabsTrigger → navigate 到插件 viewPaths 路由", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [
        {
          id: "passkey",
          settingsTabs: [
            {
              view: "passkeys",
              label: "通行密钥",
              component: () => React.createElement("div", { "data-testid": "plugin-panel-passkeys" }),
            },
          ],
          viewPaths: { settings: { passkeys: "passkeys" } },
        },
      ],
    });
    const { container, unmount } = renderSettings({ view: "account" });
    const triggers = container.querySelectorAll('[data-slot="tabs-trigger"]');
    expect(triggers.length).toBe(3);
    act(() => {
      (triggers[2] as HTMLElement).click();
    });
    expect(mockNavigate.mock.calls[0]?.[0]).toEqual({
      to: "/dashboard/settings/passkeys",
    });
    unmount();
  });

  it("插件 settingsTabs 渲染自定义标签与面板", () => {
    // settingsTab.component 由插件提供：直接渲染一个可断言的占位面板
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [
        {
          id: "passkey",
          settingsTabs: [
            {
              view: "passkeys",
              label: "通行密钥",
              component: () => React.createElement("div", { "data-testid": "plugin-panel-passkeys" }),
            },
          ],
          viewPaths: { settings: { passkeys: "passkeys" } },
        },
      ],
    });
    const { container, unmount } = renderSettings({ view: "passkeys" });
    expect(container.textContent).toContain("通行密钥");
    expect(container.querySelector('[data-testid="plugin-panel-passkeys"]')).not.toBeNull();
    unmount();
  });
});
