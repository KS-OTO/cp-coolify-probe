/// <reference lib="dom" />

/**
 * 设置组统一 Tab 导航（A-75）测试。
 *
 * 用户故事：作为已登录用户，访问 `/dashboard/settings/**` 的任意一段
 * （account / security / organizations / preferences / api-keys）都应看到同一组
 * Tab，当前段高亮，点击即切换到对应路由；文案走 intlayer `settings` 字典，
 * 字典缺失时回退官方 `localization.settings`，再回退路由段本身。
 *
 * 实现说明：`@better-auth-ui/react`（useAuth）与 `next/navigation`（usePathname）
 * mock；`@/components/ui/tabs` 走真实 Radix 实现，以 `data-state` 断言激活段。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockUsePathname = mock(() => "/zh-CN/dashboard/settings/account");

const SETTINGS_TAB_TEXTS: Record<string, string> = {
  title: "个人设置",
  tabAccount: "账户",
  tabSecurity: "安全",
  tabOrganizations: "组织",
  tabPreferences: "偏好设置",
  tabApiKeys: "API 密钥",
  tabPhone: "手机号",
};

const mockUseIntlayer = mock(() => SETTINGS_TAB_TEXTS);
const mockUseAuth = mock(() => ({
  basePaths: { auth: "/auth", settings: "/dashboard/settings" },
  viewPaths: { settings: { account: "account", security: "security" } },
  plugins: [
    {
      id: "organization",
      viewPaths: { settings: { organizations: "organizations" } },
    },
  ],
  localization: {
    settings: {
      account: "Account",
      security: "Security",
      settings: "Settings",
    },
  },
  navigate: mockNavigate,
}));

mock.module("next/navigation", () => ({ usePathname: mockUsePathname }));
mock.module("@better-auth-ui/react", () => ({ useAuth: mockUseAuth }));
mock.module("next-intlayer", () => ({ useIntlayer: mockUseIntlayer }));

// 故意动态导入：mock.module 必须先于被测模块求值（静态导入会让真实模块抢先）
const { SettingsTabsNav } = await import("./settings-tabs-nav");

function renderNav() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SettingsTabsNav));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 全部 Tab 触发器（按 DOM 顺序） */
function triggers(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('[data-slot="tabs-trigger"]')];
}

beforeEach(() => {
  mockNavigate.mockClear();
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    viewPaths: { settings: { account: "account", security: "security" } },
    plugins: [
      {
        id: "organization",
        viewPaths: { settings: { organizations: "organizations" } },
      },
    ],
    localization: {
      settings: {
        account: "Account",
        security: "Security",
        settings: "Settings",
      },
    },
    navigate: mockNavigate,
  });
  mockUsePathname.mockReset();
  mockUsePathname.mockReturnValue("/zh-CN/dashboard/settings/account");
  mockUseIntlayer.mockReset();
  mockUseIntlayer.mockReturnValue(SETTINGS_TAB_TEXTS);
});

describe("SettingsTabsNav（A-75 统一 Tab）", () => {
  it("官方段 + 插件段 + 业务段合并为同一组 Tab（顺序稳定）", () => {
    const { container, unmount } = renderNav();
    expect(triggers(container).map((el) => el.textContent)).toEqual([
      "账户",
      "安全",
      "组织",
      "偏好设置",
      "API 密钥",
      "手机号",
    ]);
    unmount();
  });

  it("去重：插件贡献与官方/业务同名段时只出现一次", () => {
    mockUseAuth.mockReturnValue({
      basePaths: { settings: "/dashboard/settings" },
      viewPaths: { settings: { account: "account", security: "security" } },
      plugins: [
        {
          viewPaths: {
            settings: { account: "account", preferences: "preferences" },
          },
        },
      ],
      localization: { settings: {} },
      navigate: mockNavigate,
    });
    const { container, unmount } = renderNav();
    // 官方 account + 插件重复的 account/preferences 去重后仅剩业务 api-keys 追加
    expect(triggers(container).map((el) => el.textContent)).toEqual(["账户", "安全", "偏好设置", "API 密钥", "手机号"]);
    unmount();
  });

  it("无插件时仍含业务段（preferences / api-keys / phone）", () => {
    mockUseAuth.mockReturnValue({
      basePaths: { settings: "/dashboard/settings" },
      viewPaths: { settings: { account: "account", security: "security" } },
      plugins: [],
      localization: { settings: {} },
      navigate: mockNavigate,
    });
    const { container, unmount } = renderNav();
    expect(triggers(container).map((el) => el.textContent)).toEqual(["账户", "安全", "偏好设置", "API 密钥", "手机号"]);
    unmount();
  });

  it("当前段按 pathname 判定并高亮", () => {
    mockUsePathname.mockReturnValue("/zh-CN/dashboard/settings/api-keys");
    const { container, unmount } = renderNav();
    const active = triggers(container).filter((el) => el.getAttribute("data-state") === "active");
    expect(active).toHaveLength(1);
    expect(active[0]?.textContent).toBe("API 密钥");
    unmount();
  });

  it("插件段（organizations）同样按 pathname 高亮", () => {
    mockUsePathname.mockReturnValue("/en/dashboard/settings/organizations");
    const { container, unmount } = renderNav();
    expect(triggers(container)[2]?.getAttribute("data-state")).toBe("active");
    unmount();
  });

  it("设置首页（无子段）回退高亮官方 account 段", () => {
    mockUsePathname.mockReturnValue("/zh-CN/dashboard/settings");
    const { container, unmount } = renderNav();
    expect(triggers(container)[0]?.getAttribute("data-state")).toBe("active");
    unmount();
  });

  it("点击 Tab 经官方 navigate 跳转到对应段（locale 前缀由 provider 补齐）", () => {
    const { container, unmount } = renderNav();
    act(() => {
      triggers(container)[3]?.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/dashboard/settings/preferences",
    });
    unmount();
  });

  it("字典缺键时回退官方 localization.settings，再回退路由段本身", () => {
    mockUseAuth.mockReturnValue({
      basePaths: { settings: "/dashboard/settings" },
      viewPaths: { settings: { account: "account", security: "security" } },
      plugins: [{ viewPaths: { settings: { passkeys: "passkeys" } } }],
      localization: { settings: { account: "Account", security: "Security" } },
      navigate: mockNavigate,
    });
    mockUseIntlayer.mockReturnValue({
      title: "个人设置",
      tabPreferences: "偏好设置",
    });
    const { container, unmount } = renderNav();
    expect(triggers(container).map((el) => el.textContent)).toEqual([
      "Account",
      "Security",
      "passkeys",
      "偏好设置",
      "api-keys",
      "phone",
    ]);
    unmount();
  });

  it("TabList 带无障碍标签（字典标题）", () => {
    const { container, unmount } = renderNav();
    expect(container.querySelector('[data-slot="tabs-list"]')?.getAttribute("aria-label")).toBe("个人设置");
    unmount();
  });
});
