/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为访问者，我需要公共页面顶部导航栏来快速导航和了解登录状态。
 * v2.2：用户区由官方 UserButton 承担（未登录显示登录/注册菜单项；
 * 已登录显示用户信息 + 后台入口），本测试提供 Auth 上下文 stub。
 * A-78（缺陷收敛）：用户区为**单实例** ResponsiveUserButton——断点只切换
 * 触发器形态（icon/全量），不再挂两份 UserButton（旧实现重复 useSession、
 * 双份下拉 DOM，且移动端 icon 实例丢失 links）。
 */
import { afterEach, beforeEach, describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import { getLocalizedUrl } from "intlayer";

afterEach(() => {
  document.body.innerHTML = "";
});

const mockPush = mock(() => {});
const mockUseLocale = mock(() => ({}));
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockUseSetActiveSession = mock(() => ({}));
/** 断点替身（ResponsiveUserButton 依此切换 icon/全量触发器） */
const mockUseIsMobile = mock(() => false);

mock.module("@/hooks/use-mobile", () => ({
  useIsMobile: mockUseIsMobile,
}));

// LanguageSwitcher 自带 DropdownMenu（trigger/content 会污染单实例计数），
// 本测试只验用户区收敛，stub 之（其自身行为见 LanguageSwitcher.test.tsx）
mock.module("@/components/layout/LanguageSwitcher", () => ({
  default: () => React.createElement("div", { "data-testid": "language-switcher" }),
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

mock.module("next-intlayer", () => {
  // 双形态节点：可渲染（String 对象）+ .value 可访问（与生产 IntlayerNode 一致）
  const n = (v: string) => Object.assign(new String(v), { value: v });
  return {
    useLocale: mockUseLocale,
    useIntlayer: (key: string) =>
      key === "layout"
        ? {
            "layout.language.switch": n("切换语言"),
            "layout.header.home": n("首页"),
            "layout.header.enterDashboard": n("进入后台"),
            "layout.header.announcements": n("公告"),
          }
        : {},
  };
});

// 官方 UserButton 依赖的 Auth 上下文
mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: mockUseSetActiveSession,
}));

mock.module("@/components/auth/use-is-hydrated", () => ({
  useIsHydrated: () => true,
}));

// 下拉菜单轻量 stub：UserButton 菜单内容恒常渲染（Radix 展开行为由
// ui/dropdown-menu.test.tsx 负责），直接断言菜单项
mock.module("@/components/ui/dropdown-menu", () => {
  const slot = (name: string, ...children: React.ReactNode[]) =>
    React.createElement("div", { "data-slot": name }, ...children);
  return {
    DropdownMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    DropdownMenuTrigger: ({ children, ...rest }: { children: React.ReactNode; "aria-label"?: string }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-trigger", ...rest }, children),
    DropdownMenuContent: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-content", children),
    DropdownMenuGroup: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-group", children),
    DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-item", onClick }, children),
    DropdownMenuSub: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    DropdownMenuSubTrigger: ({ children }: { children: React.ReactNode }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-sub-trigger" }, children),
    DropdownMenuSubContent: ({ children }: { children: React.ReactNode }) =>
      slot("dropdown-menu-sub-content", children),
    DropdownMenuLabel: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-label", children),
    DropdownMenuSeparator: () => React.createElement("hr", { "data-slot": "dropdown-menu-separator" }),
  };
});

import PublicHeader from "./PublicHeader";

const AUTH_CONTEXT = {
  authClient: { id: "auth-client-stub" },
  basePaths: { auth: "/auth", settings: "/dashboard/settings" },
  viewPaths: {
    auth: {
      redirect: "redirect",
      signIn: "sign-in",
      signUp: "sign-up",
      forgotPassword: "forgot-password",
      resetPassword: "reset-password",
      resetLinkSent: "reset-link-sent",
      signOut: "sign-out",
      verifyEmail: "verify-email",
    },
    settings: { account: "account", security: "security" },
  },
  localization: {
    auth: { account: "账户", signIn: "登录", signUp: "注册", signOut: "退出登录" },
    settings: { settings: "设置", account: "账户", security: "安全" },
  },
  plugins: [],
  navigate: ({ to }: { to: string }) => mockPush(to),
};

const SESSION = {
  user: {
    id: "u1",
    name: "Alice",
    email: "alice@example.com",
    emailVerified: true,
    image: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
};

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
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
  mockPush.mockReset();
  mockUseLocale.mockReset();
  mockUseLocale.mockReturnValue({
    locale: "zh-CN",
    availableLocales: ["zh-CN", "zh-HK", "en"],
    setLocale: mock(() => {}),
  });
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(AUTH_CONTEXT);
  mockUseSession.mockReset();
  mockUseSession.mockReturnValue({ data: SESSION, isPending: false });
  mockUseSetActiveSession.mockReset();
  mockUseSetActiveSession.mockReturnValue({ isPending: false });
  mockUseIsMobile.mockReset();
  mockUseIsMobile.mockReturnValue(false);
});

describe("PublicHeader（公共页头组件）", () => {
  it("应渲染 header 与 Logo 区域而不崩溃", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    expect(container.querySelector("header")).not.toBeNull();
    unmount();
  });

  it("已登录时显示用户信息（UserButton 读取会话）", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    expect(container.textContent).toContain("Alice");
    unmount();
  });

  it("已登录时 UserButton 菜单包含后台入口、设置与登出", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    // stub 恒常渲染菜单内容：links 注入的后台入口 + 官方账户/安全/登出项
    const items = [...container.querySelectorAll('[data-slot="dropdown-menu-item"]')].map((node) =>
      node.textContent?.trim(),
    );
    expect(items).toContain("进入后台");
    expect(items).toContain("设置");
    expect(items).toContain("退出登录");
    unmount();
  });

  it("未登录时 UserButton 提供登录/注册入口", () => {
    mockUseSession.mockReturnValue({ data: null, isPending: false });
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    const items = [...container.querySelectorAll('[data-slot="dropdown-menu-item"]')].map((node) =>
      node.textContent?.trim(),
    );
    expect(items).toContain("登录");
    expect(items).toContain("注册");
    unmount();
  });

  it("P2-13：公共页头有常驻公告入口 → 跳转本地化 /announcements", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    const link = [...container.querySelectorAll("button")].find((node) => node.textContent?.includes("公告"));
    expect(link).not.toBeNull();
    act(() => {
      link?.click();
    });
    expect(mockPush).toHaveBeenCalledWith(getLocalizedUrl("/announcements", "zh-CN"));
    unmount();
  });

  it("点击首页按钮 → router.push 到本地化首页路径", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    const homeButton = [...container.querySelectorAll("button")].find((node) => node.textContent?.includes("首页"));
    expect(homeButton).not.toBeNull();
    act(() => {
      homeButton?.click();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(getLocalizedUrl("/", "zh-CN"));
    unmount();
  });

  it("单实例（A-78）：桌面断点恰一个触发器 + 一个下拉内容", () => {
    mockUseIsMobile.mockReturnValue(false);
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    expect(container.querySelectorAll('[data-slot="dropdown-menu-trigger"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="dropdown-menu-content"]')).toHaveLength(1);
    // 桌面触发器显示用户姓名（全量形态不回退）
    expect(container.querySelector('[data-slot="dropdown-menu-trigger"]')?.textContent).toContain("Alice");
    unmount();
  });

  it("单实例（A-78/A-82）：移动断点仍恰一个实例，icon 触发器带 aria-label 且 links 不丢失", () => {
    mockUseIsMobile.mockReturnValue(true);
    const { container, unmount } = renderComponent(React.createElement(PublicHeader));
    expect(container.querySelectorAll('[data-slot="dropdown-menu-trigger"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="dropdown-menu-content"]')).toHaveLength(1);
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]');
    expect(trigger?.getAttribute("aria-label")).toBe("账户");
    // 旧 icon 实例未传 links（丢失后台入口）——回归锁
    const items = [...container.querySelectorAll('[data-slot="dropdown-menu-item"]')].map((node) =>
      node.textContent?.trim(),
    );
    expect(items).toContain("进入后台");
    unmount();
  });
});
