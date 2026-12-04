/// <reference lib="dom" />

/**
 * UserButton 测试。
 *
 * - 已登录：trigger 显示用户信息，菜单含设置/登出项，不含登录/注册项
 * - 未登录：trigger 显示"账户"，菜单含登录/注册项，不含设置/登出项
 * - 点击设置/登出/登录/注册 → navigate 到对应 view 路径
 * - 自定义 links 按 visibility（authenticated/unauthenticated/always）过滤，点击导航到 href
 * - hideSettings 隐藏设置项；无可分内容时不渲染分隔符（#439）
 * - size=icon 时 trigger 带 aria-label；插件 userMenuItems 渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({ data: null, isPending: false }));
const mockUseSetActiveSession = mock(() => ({ isPending: false }));

let session: { user: { name: string; email: string } } | null = null;

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: mockUseSetActiveSession,
}));

// 下拉菜单的展开/聚焦行为由 radix-ui 负责（见 ui/dropdown-menu.test.tsx），
// 这里用轻量 stub 让菜单内容恒常渲染，聚焦 UserButton 自身的契约。
mock.module("@/components/ui/dropdown-menu", () => {
  const slot = (name: string, ...children: React.ReactNode[]) =>
    React.createElement("div", { "data-slot": name }, ...children);

  return {
    DropdownMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    DropdownMenuTrigger: ({ children, ...rest }: { children: React.ReactNode; "aria-label"?: string }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-trigger", ...rest }, children),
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

const { UserButton } = await import("./user-button");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    viewPaths: {
      auth: { signIn: "sign-in", signUp: "sign-up", signOut: "sign-out" },
      settings: { account: "account" },
    },
    localization: {
      auth: { account: "账户", signIn: "登录", signUp: "注册", signOut: "退出登录" },
      settings: { settings: "设置" },
    },
    plugins: [],
    navigate: mockNavigate,
  };
}

function renderUserButton(
  props: {
    className?: string | undefined;
    size?: "default" | "icon";
    hideSettings?: boolean;
    links?: unknown[];
    sideOffset?: number;
    align?: "center" | "end" | "start";
  } = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserButton, props as never));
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

function menuItemTexts(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-slot="dropdown-menu-item"]')).map(
    (node) => node.textContent?.trim() ?? "",
  );
}

function clickMenuItem(container: HTMLElement, text: string) {
  const items = Array.from(container.querySelectorAll('[data-slot="dropdown-menu-item"]')) as HTMLButtonElement[];
  const item = items.find((node) => node.textContent?.includes(text));
  if (!item) throw new Error(`未找到菜单项: ${text}`);
  act(() => {
    item.click();
  });
}

beforeEach(() => {
  session = null;
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUseSetActiveSession.mockReset();
  mockUseSession.mockImplementation(() => ({ data: session, isPending: false }));
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSetActiveSession.mockReturnValue({ isPending: false });
});

describe("UserButton", () => {
  it("已登录 → trigger 显示用户信息，菜单含设置/登出，无登录/注册", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const { container, unmount } = renderUserButton();
    expect(container.querySelector('[data-slot="dropdown-menu-trigger"]')?.textContent).toContain("张三");
    expect(container.querySelector('[data-slot="dropdown-menu-label"]')?.textContent).toContain("张三");
    const texts = menuItemTexts(container);
    expect(texts).toContain("设置");
    expect(texts).toContain("退出登录");
    expect(texts).not.toContain("登录");
    expect(texts).not.toContain("注册");
    unmount();
  });

  it("未登录 → trigger 显示账户，菜单含登录/注册，无设置/登出", () => {
    const { container, unmount } = renderUserButton();
    expect(container.querySelector('[data-slot="dropdown-menu-trigger"]')?.textContent).toContain("账户");
    const texts = menuItemTexts(container);
    expect(texts).toContain("登录");
    expect(texts).toContain("注册");
    expect(texts).not.toContain("设置");
    expect(texts).not.toContain("退出登录");
    unmount();
  });

  it("已登录点击设置 → navigate 到设置账户页", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const { container, unmount } = renderUserButton();
    clickMenuItem(container, "设置");
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/dashboard/settings/account",
    });
    unmount();
  });

  it("已登录点击登出 → navigate 到 sign-out；未登录点击登录/注册 → 对应路径", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const loggedIn = renderUserButton();
    clickMenuItem(loggedIn.container, "退出登录");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-out" });
    loggedIn.unmount();

    session = null;
    mockNavigate.mockReset();
    const loggedOut = renderUserButton();
    clickMenuItem(loggedOut.container, "登录");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });
    mockNavigate.mockReset();
    clickMenuItem(loggedOut.container, "注册");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-up" });
    loggedOut.unmount();
  });

  it("links 按 visibility 过滤，点击导航到 href", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const { container, unmount } = renderUserButton({
      links: [
        { label: "文档", href: "/docs", visibility: "authenticated" },
        { label: "管理", href: "/admin", visibility: "unauthenticated" },
        { label: "关于", href: "/about" },
      ],
    });
    const texts = menuItemTexts(container);
    expect(texts).toContain("文档");
    expect(texts).toContain("关于");
    expect(texts).not.toContain("管理");
    clickMenuItem(container, "文档");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/docs" });
    unmount();
  });

  it("hideSettings + 无菜单内容 → 仅保留登出前的分隔符；有 links 时恢复标签组分隔符", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const bare = renderUserButton({ hideSettings: true });
    expect(menuItemTexts(bare.container)).not.toContain("设置");
    // 只有登出项前的结构性分隔符（#439：无内容时不在用户标签后加分隔符）
    expect(bare.container.querySelectorAll('[data-slot="dropdown-menu-separator"]').length).toBe(1);
    bare.unmount();

    const withLink = renderUserButton({
      hideSettings: true,
      links: [{ label: "文档", href: "/docs" }],
    });
    expect(withLink.container.querySelectorAll('[data-slot="dropdown-menu-separator"]').length).toBe(2);
    withLink.unmount();
  });

  it("size=icon → trigger 带 aria-label=账户，无用户信息文本", () => {
    const { container, unmount } = renderUserButton({ size: "icon" });
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]');
    expect(trigger?.getAttribute("aria-label")).toBe("账户");
    expect(trigger?.textContent).not.toContain("账户");
    unmount();
  });

  it("插件 userMenuItems 渲染在菜单内", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const PluginItem = () => React.createElement("div", { "data-testid": "plugin-menu-item" });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "passkey", userMenuItems: [PluginItem] }],
    });
    const { container, unmount } = renderUserButton();
    expect(container.querySelector('[data-testid="plugin-menu-item"]')).not.toBeNull();
    unmount();
  });

  it("未登录 → 插件 userMenuItems 仍渲染在登录/注册之后", () => {
    session = null;
    const PluginItem = () => React.createElement("div", { "data-testid": "plugin-menu-item-guest" });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "passkey", userMenuItems: [PluginItem] }],
    });
    const { container, unmount } = renderUserButton();
    const texts = menuItemTexts(container);
    expect(texts).toContain("登录");
    expect(texts).toContain("注册");
    expect(container.querySelector('[data-testid="plugin-menu-item-guest"]')).not.toBeNull();
    unmount();
  });

  it("hideSettings + 插件菜单项 → some 探测命中，保留内容分隔符", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const PluginItem = () => React.createElement("div", { "data-testid": "plugin-menu-item" });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      hideSettings: true,
      plugins: [{ id: "passkey", userMenuItems: [PluginItem] }],
    });
    const { container, unmount } = renderUserButton({ hideSettings: true });
    expect(container.querySelector('[data-testid="plugin-menu-item"]')).not.toBeNull();
    // 插件菜单项使 hasSessionMenuItems 为真（#439：菜单项间保留结构性分隔符）
    expect(container.querySelectorAll('[data-slot="dropdown-menu-separator"]').length).toBe(2);
    unmount();
  });
});
