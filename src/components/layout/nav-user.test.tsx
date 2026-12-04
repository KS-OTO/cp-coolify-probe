/// <reference lib="dom" />

/**
 * 用户故事：作为用户，我需要在侧边栏底部看到用户卡（sidebar-08 NavUser 结构）：
 * 未登录时提供登录/注册入口；已登录时显示姓名/邮箱并给出账户/安全/API Keys/
 * 组织/语言/插件菜单项/登出菜单；会话加载中显示固定骨架，不闪现未登录菜单。
 *
 * 行为契约（src/components/layout/nav-user.tsx）：
 * - 会话三分支：加载中骨架 / 已登录菜单 / 未登录菜单
 * - 菜单项点击 → navigate；登出走官方登出页（/{locale}/auth/sign-out，
 *   与公开页 UserButton 同路径，禁止裸调 signOut——issue #73）
 * - 头像 fallback 取姓名首字符大写，空姓名回退「U」
 * - A-79（对齐官方）：插件菜单项**动态**渲染自 useAuth().plugins 的
 *   userMenuItems（新增插件项自动出现，不再静态 import ThemeToggleItem/
 *   SwitchAccountSubmenu）；语言项走 buildUserMenuExtensions() 扩展点
 * - A-31：组织入口 navigate /dashboard/settings/organizations（文案复用
 *   layout 字典 nav.dashboard.organizations）
 * - A-68：API Keys 唯一深链入口在本组件（PublicHeader/UserButton 侧不重复）
 *
 * Radix 先例（见 ui/dropdown-menu.test.tsx、user-button.test.tsx）：happy-dom 下
 * 菜单展开/聚焦行为由 radix-ui 负责，这里用轻量 stub 让菜单内容恒常渲染，
 * 直接驱动 onClick 断言行为。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockNavigate = mock(() => {});
let mockSession: { data: { user: { name: string; email: string; image: string | null } } | null; isPending: boolean } =
  {
    data: null,
    isPending: false,
  };
/** 已注册 UI 插件（用例逐条改写：插件 userMenuItems 动态渲染断言） */
let mockPlugins: { id: string; userMenuItems?: React.ComponentType[] }[] = [];

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: { id: "stub" },
    navigate: mockNavigate,
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in", signUp: "sign-up", signOut: "sign-out" } },
    plugins: mockPlugins,
  }),
  useSession: () => mockSession,
}));
// LanguageSubMenuItem/buildUserMenuExtensions（语言子菜单，真实实现有自己的测试）——stub 渲染
mock.module("@/components/auth/user-menu-extensions", () => ({
  LanguageSubMenuItem: () => React.createElement("div", { "data-testid": "language-sub-item" }, "语言"),
  buildUserMenuExtensions: () => [
    React.createElement("div", { key: "lang", "data-testid": "language-sub-item" }, "语言"),
  ],
}));
mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    "layout.header.user": "用户",
    "layout.header.login": "登录",
    "layout.userMenu.signUp": "注册",
    "layout.userMenu.account": "账户",
    "layout.userMenu.logout": "退出登录",
    "nav.dashboard.settingsSecurity": "安全",
    "nav.dashboard.settingsApiKeys": "API Keys",
    "nav.dashboard.organizations": "组织与邀请",
  }),
}));
// sidebar 轻量 stub：NavUser 只消费结构组件与 useSidebar
mock.module("@/components/ui/sidebar", () => ({
  SidebarMenu: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-slot": "sidebar-menu" }, children),
  SidebarMenuItem: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-slot": "sidebar-menu-item" }, children),
  SidebarMenuButton: ({ children }: { children: React.ReactNode }) =>
    React.createElement("button", { type: "button", "data-slot": "sidebar-menu-button" }, children),
  useSidebar: () => ({ isMobile: false }),
}));
// 下拉菜单轻量 stub：内容恒常渲染，Item 渲染为可点击 button
mock.module("@/components/ui/dropdown-menu", () => {
  const slot = (name: string, ...children: React.ReactNode[]) =>
    React.createElement("div", { "data-slot": name }, ...children);
  return {
    DropdownMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    DropdownMenuContent: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-content", children),
    DropdownMenuGroup: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-group", children),
    DropdownMenuItem: ({
      children,
      onClick,
      variant,
    }: {
      children: React.ReactNode;
      onClick?: () => void;
      variant?: string;
    }) =>
      React.createElement(
        "button",
        {
          type: "button",
          "data-slot": "dropdown-menu-item",
          onClick,
          ...(variant !== undefined ? { "data-variant": variant } : {}),
        },
        children,
      ),
    DropdownMenuLabel: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-label", children),
    DropdownMenuSeparator: () => React.createElement("hr", { "data-slot": "dropdown-menu-separator" }),
  };
});

import { NavUser } from "./nav-user";

afterEach(() => {
  document.body.innerHTML = "";
});

beforeEach(() => {
  mockNavigate.mockReset();
  mockSession = { data: null, isPending: false };
  mockPlugins = [];
});

function renderNavUser() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(NavUser));
  });
  const items = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-item"]'));
  const clickItem = (text: string) => {
    const item = items().find((node) => node.textContent?.includes(text));
    expect(item).not.toBeNull();
    act(() => {
      item?.click();
    });
  };
  return { container, items, clickItem, unmount: () => act(() => root.unmount()) };
}

function signInSession() {
  mockSession = {
    data: { user: { name: "张三", email: "zhang@example.com", image: null } },
    isPending: false,
  };
}

describe("NavUser（sidebar-08 用户卡）", () => {
  it("未登录：显示「用户」占位与登录/注册菜单", () => {
    const { container, items, unmount } = renderNavUser();
    expect(container.textContent).toContain("用户");
    expect(items().map((node) => node.textContent)).toEqual(["登录", "注册"]);
    unmount();
  });

  it("已登录：显示姓名/邮箱与首字符头像，菜单含账户/安全/API Keys/组织/语言/登出", () => {
    signInSession();
    const { container, items, unmount } = renderNavUser();
    expect(container.textContent).toContain("张三");
    expect(container.textContent).toContain("zhang@example.com");
    // A-68：API Keys 唯一深链在本组件；A-31：组织入口（layout 字典键）
    expect(items().map((node) => node.textContent?.trim())).toEqual([
      "账户",
      "安全",
      "API Keys",
      "组织与邀请",
      "退出登录",
    ]);
    expect(container.querySelector('[data-testid="language-sub-item"]')).not.toBeNull();
    // 登出项渲染 destructive 变体
    expect(items().at(-1)?.getAttribute("data-variant")).toBe("destructive");
    unmount();
  });

  it("已登录点击账户/安全/API Keys/组织 → navigate 到对应路径", () => {
    signInSession();
    const { clickItem, unmount } = renderNavUser();
    clickItem("账户");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard/settings/account" });
    clickItem("安全");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard/settings/security" });
    clickItem("API Keys");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard/settings/api-keys" });
    clickItem("组织与邀请");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard/settings/organizations" });
    unmount();
  });

  it("未登录点击登录/注册 → navigate 到对应认证路径", () => {
    const { clickItem, unmount } = renderNavUser();
    clickItem("登录");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });
    clickItem("注册");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-up" });
    unmount();
  });

  it("已登录点击登出 → navigate 到官方登出页 /auth/sign-out（locale 前缀由 AuthProvider 补齐）", () => {
    signInSession();
    const { clickItem, unmount } = renderNavUser();
    clickItem("退出登录");
    // issue #73 契约：登出经官方登出页（复用其 onSuccess/onError 落点），
    // 不再裸调 signOut mutation（后者不跳转，会话已销毁仍停留后台）
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-out" });
    unmount();
  });

  it("会话加载中：渲染固定骨架，不闪现未登录菜单", () => {
    mockSession = { data: null, isPending: true };
    const { container, items, unmount } = renderNavUser();
    // 骨架：三个 motion-safe:animate-pulse 占位块（头像 + 两行文本）
    expect(container.querySelectorAll('[class*="animate-pulse"]')).toHaveLength(3);
    expect(items()).toHaveLength(0);
    expect(container.textContent).not.toContain("登录");
    unmount();
  });

  it("空姓名用户：头像 fallback 回退「U」", () => {
    mockSession = {
      data: { user: { name: "", email: "anon@example.com", image: null } },
      isPending: false,
    };
    const { container, unmount } = renderNavUser();
    expect(container.textContent).toContain("U");
    unmount();
  });

  it("A-79：插件 userMenuItems 动态渲染（多插件多项，新增即出现）", () => {
    signInSession();
    const PluginItem = () => React.createElement("div", { "data-testid": "plugin-item" }, "插件项");
    mockPlugins = [
      { id: "theme", userMenuItems: [PluginItem] },
      { id: "multi-session", userMenuItems: [PluginItem, PluginItem] },
    ];
    const { container, unmount } = renderNavUser();
    expect(container.querySelectorAll('[data-testid="plugin-item"]')).toHaveLength(3);
    unmount();
  });

  it("A-79：已登录未配置任何插件 → 无插件项且骨架/菜单不报错（静态 import 回归锁）", () => {
    signInSession();
    mockPlugins = [];
    const { container, items, unmount } = renderNavUser();
    expect(container.querySelector('[data-testid="theme-toggle-item"]')).toBeNull();
    expect(container.querySelector('[data-testid="switch-account-submenu"]')).toBeNull();
    expect(items().map((node) => node.textContent?.trim())).toEqual([
      "账户",
      "安全",
      "API Keys",
      "组织与邀请",
      "退出登录",
    ]);
    unmount();
  });

  it("A-79：未登录态同样渲染插件 userMenuItems（对齐官方 UserButton）", () => {
    const PluginItem = () => React.createElement("div", { "data-testid": "plugin-item-guest" }, "插件访客项");
    mockPlugins = [{ id: "theme", userMenuItems: [PluginItem] }];
    const { container, unmount } = renderNavUser();
    expect(container.querySelector('[data-testid="plugin-item-guest"]')).not.toBeNull();
    unmount();
  });
});
