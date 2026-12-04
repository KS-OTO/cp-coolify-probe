/// <reference lib="dom" />

/**
 * ResponsiveUserButton 测试（缺陷 A-78：公共头单实例用户按钮）。
 *
 * 用户故事：公共页头在移动/桌面断点下只挂载 **一个** UserButton 实例
 * （旧实现挂两个：icon 版 + 桌面版，各自 useSession + 各渲染一份下拉 DOM，
 * 会话请求 ×2、隐藏下拉 DOM ×1、icon 版还丢 links）；ResponsiveUserButton
 * 按 useIsMobile 切换 size，links/align/hideSettings 全断点一致透传。
 *
 * 行为契约：
 * - 任一断点：dropdown-menu-content / dropdown-menu-trigger 各恰一个（单实例）
 * - 桌面：trigger 含用户姓名（default size）
 * - 移动：trigger 仅头像且带 aria-label（icon size 可访问名称，A-82）
 * - links（含 ReactElement 扩展项）在两个断点都渲染（旧 icon 实例丢失问题回归锁）
 * - align 透传到下拉内容；hideSettings 透传
 * - SSR/首屏防溢出守卫 class（max-sm: …sr-only 折叠）随 default size 下发
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({ data: null, isPending: false }));
const mockUseSetActiveSession = mock(() => ({ isPending: false }));

/** useIsMobile 替身（用例逐条改写断点） */
const mobileState = { isMobile: false };

mock.module("@/hooks/use-mobile", () => ({
  useIsMobile: () => mobileState.isMobile,
}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: mockUseSetActiveSession,
}));

/** 下拉内容最后一次收到的 props（断言 align 透传） */
const lastContentProps: { align?: string } = {};

mock.module("@/components/ui/dropdown-menu", () => {
  const slot = (name: string, ...children: React.ReactNode[]) =>
    React.createElement("div", { "data-slot": name }, ...children);
  return {
    DropdownMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    DropdownMenuTrigger: ({ children, ...rest }: { children: React.ReactNode; "aria-label"?: string }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-trigger", ...rest }, children),
    DropdownMenuContent: ({ children, align }: { children: React.ReactNode; align?: string }) => {
      lastContentProps.align = align;
      return slot("dropdown-menu-content", children);
    },
    DropdownMenuGroup: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-group", children),
    DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-item", onClick }, children),
    DropdownMenuLabel: ({ children }: { children: React.ReactNode }) => slot("dropdown-menu-label", children),
    DropdownMenuSeparator: () => React.createElement("hr", { "data-slot": "dropdown-menu-separator" }),
  };
});

const { ResponsiveUserButton } = await import("./responsive-user-button");

const ExtensionStub = () => React.createElement("div", { "data-slot": "dropdown-menu-item" }, "语言");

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

function renderButton(props: Parameters<typeof React.createElement>[1] = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ResponsiveUserButton, props as never));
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

beforeEach(() => {
  mobileState.isMobile = false;
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUseSetActiveSession.mockReset();
  mockUseSession.mockReturnValue({ data: { user: { name: "张三", email: "zhang@example.com" } }, isPending: false });
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSetActiveSession.mockReturnValue({ isPending: false });
  lastContentProps.align = undefined;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ResponsiveUserButton（单实例断点用户按钮）", () => {
  it("桌面断点：恰一个 trigger/content，trigger 显示姓名，links 渲染", () => {
    const { container, unmount } = renderButton({
      align: "end",
      links: [
        { label: "进入后台", href: "/dashboard", visibility: "authenticated" },
        React.createElement(ExtensionStub, { key: "ext" }),
      ],
    });
    expect(container.querySelectorAll('[data-slot="dropdown-menu-trigger"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="dropdown-menu-content"]')).toHaveLength(1);
    expect(container.querySelector('[data-slot="dropdown-menu-trigger"]')?.textContent).toContain("张三");
    const texts = menuItemTexts(container);
    expect(texts).toContain("进入后台");
    expect(texts).toContain("语言");
    expect(texts).toContain("设置");
    unmount();
  });

  it("移动断点：仍恰一个 trigger/content（单实例收敛，A-78），links 不丢失", () => {
    mobileState.isMobile = true;
    const { container, unmount } = renderButton({
      align: "end",
      links: [
        { label: "进入后台", href: "/dashboard", visibility: "authenticated" },
        React.createElement(ExtensionStub, { key: "ext" }),
      ],
    });
    expect(container.querySelectorAll('[data-slot="dropdown-menu-trigger"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="dropdown-menu-content"]')).toHaveLength(1);
    const texts = menuItemTexts(container);
    expect(texts).toContain("进入后台");
    expect(texts).toContain("语言");
    unmount();
  });

  it("移动断点：trigger 为 icon 模式，带 aria-label 可访问名称且不含姓名文本（A-82）", () => {
    mobileState.isMobile = true;
    const { container, unmount } = renderButton();
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]');
    expect(trigger?.getAttribute("aria-label")).toBe("账户");
    // icon 模式仅头像：default 模式的邮箱/姓名网格文本不出现
    expect(trigger?.textContent).not.toContain("zhang@example.com");
    unmount();
  });

  it("align 透传到下拉内容；hideSettings 透传生效", () => {
    const { container, unmount } = renderButton({ align: "end", hideSettings: true });
    expect(lastContentProps.align).toBe("end");
    expect(menuItemTexts(container)).not.toContain("设置");
    unmount();
  });

  it("SSR/首屏防溢出守卫：桌面 size 下发 max-sm 折叠类（水合前移动端不溢出）", () => {
    const { container, unmount } = renderButton();
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]');
    expect(trigger?.getAttribute("class")).toContain("max-sm:[&_.grid]:sr-only");
    unmount();
  });
});
