/// <reference lib="dom" />

/**
 * ManageAccount 测试。
 *
 * - 当前会话：显示 signOut 按钮，点击 → revoke multi-session（sessionToken）
 * - 其他会话：菜单含"切换账户"，点击 → setActiveSession（sessionToken）
 * - isPending 且无 deviceSession：渲染骨架、无操作按钮
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["token-2"].join("");
const TEST_FIXTURE_2 = ["token-1"].join("");

const mockSetActiveSession = mock(() => {});
const mockRevokeSession = mock(() => {});
const mockSignOut = mock(() => {});
const mockNavigate = mock(() => {});
const mockClear = mock(() => {});
const mockRefresh = mock(() => {});

mock.module("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
mock.module("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: mockClear }) }));

let sessionData: {
  session: { id: string; userId: string; token: string };
  user: { id: string; name: string; email: string };
} | null = null;

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: {},
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
    navigate: mockNavigate,
    localization: {
      auth: { signOut: "Sign out" },
      settings: { revokeSessionSuccess: "Session revoked" },
    },
  }),
  useSignOut: (_client: unknown, options?: { onSuccess?: () => void }) => ({
    mutate: () => {
      mockSignOut();
      options?.onSuccess?.();
    },
    isPending: false,
  }),
  useAuthPlugin: () => ({ localization: { switchAccount: "Switch account" } }),
  useSession: () => ({ data: sessionData, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: () => ({ mutate: mockSetActiveSession, isPending: false }),
  useRevokeMultiSession: () => ({ mutate: mockRevokeSession, isPending: false }),
  // multi-session-plugin 间接加载 switch-account 组件，保持该导出可解析
  useListDeviceSessions: () => ({ data: [], isPending: false }),
}));

// 菜单展开行为由 base-ui 负责（已在 ui/dropdown-menu.test.tsx 覆盖），
// 这里恒常渲染菜单内容以聚焦组件自身契约。
type StubProps = {
  children?: React.ReactNode;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
  "aria-label"?: string;
  checked?: boolean;
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
};

function slot(name: string, children?: React.ReactNode) {
  return React.createElement("div", { "data-slot": name }, children);
}

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuPortal: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled, className, "aria-label": ariaLabel }: StubProps) =>
    React.createElement(
      "button",
      {
        type: "button",
        "data-slot": "dropdown-menu-trigger",
        disabled,
        className,
        "aria-label": ariaLabel,
      },
      children,
    ),
  DropdownMenuContent: ({ children }: StubProps) => slot("dropdown-menu-content", children),
  DropdownMenuGroup: ({ children }: StubProps) => slot("dropdown-menu-group", children),
  DropdownMenuLabel: ({ children }: StubProps) => slot("dropdown-menu-label", children),
  DropdownMenuItem: ({ children, disabled, onClick }: StubProps) =>
    React.createElement("button", { type: "button", "data-slot": "dropdown-menu-item", disabled, onClick }, children),
  DropdownMenuCheckboxItem: ({ children, checked, onCheckedChange }: StubProps) =>
    React.createElement(
      "button",
      {
        type: "button",
        "data-slot": "dropdown-menu-checkbox-item",
        "data-checked": String(checked),
        onClick: () => onCheckedChange?.(!checked),
      },
      children,
    ),
  DropdownMenuRadioGroup: ({ children }: StubProps) => slot("dropdown-menu-radio-group", children),
  DropdownMenuRadioItem: ({ children, onClick }: StubProps) =>
    React.createElement("button", { type: "button", "data-slot": "dropdown-menu-radio-item", onClick }, children),
  DropdownMenuSeparator: () => React.createElement("hr", { "data-slot": "dropdown-menu-separator" }),
  DropdownMenuShortcut: ({ children }: StubProps) => slot("dropdown-menu-shortcut", children),
  DropdownMenuSub: ({ children }: StubProps) => slot("dropdown-menu-sub", children),
  DropdownMenuSubTrigger: ({ children }: StubProps) => slot("dropdown-menu-sub-trigger", children),
  DropdownMenuSubContent: ({ children }: StubProps) => slot("dropdown-menu-sub-content", children),
}));

const { ManageAccount } = await import("./manage-account");

const deviceSession = {
  session: { id: "s2", userId: "u2", token: TEST_FIXTURE_1 },
  user: { id: "u2", name: "Other User", email: "other@example.com" },
};

const currentSession = {
  session: { id: "s1", userId: "u1", token: TEST_FIXTURE_2 },
  user: { id: "u1", name: "Me", email: "me@example.com" },
};

function render(props: Parameters<typeof ManageAccount>[0]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ManageAccount, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function buttons(container: HTMLElement) {
  return Array.from(container.querySelectorAll("button"));
}

beforeEach(() => {
  mockSetActiveSession.mockReset();
  mockRevokeSession.mockReset();
  mockSignOut.mockReset();
  mockNavigate.mockReset();
  mockClear.mockReset();
  mockRefresh.mockReset();
  sessionData = null;
});

describe("ManageAccount", () => {
  it("当前会话：signOut 按钮走官方登出并跳转登录页（而非静默吊销）", () => {
    sessionData = currentSession;
    const { container, unmount } = render({
      deviceSession: {
        session: { ...deviceSession.session, userId: currentSession.session.userId },
        user: deviceSession.user,
      },
    });

    const signOut = buttons(container).find((button) => button.textContent?.includes("Sign out"));
    expect(signOut).toBeDefined();
    act(() => signOut?.click());
    // 吊销当前会话 = 退出登录：官方 useSignOut 会清 auth 缓存并跳转登录页；
    // 原实现只 revokeMultiSession，界面停留已登录外壳（API 全 401）。
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockRevokeSession).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
    // 当前会话不渲染切换菜单
    expect(container.textContent).not.toContain("Switch account");

    unmount();
  });

  it("其他会话：菜单切换账户 → setActiveSession", () => {
    sessionData = currentSession;
    const { container, unmount } = render({ deviceSession });

    expect(container.textContent).toContain("Other User");
    expect(container.textContent).toContain("Switch account");

    const switchItem = buttons(container).find((button) => button.textContent?.includes("Switch account"));
    act(() => switchItem?.click());
    expect(mockSetActiveSession).toHaveBeenCalledWith({ sessionToken: "token-2" });

    unmount();
  });

  it("isPending 且无 deviceSession：骨架占位、无操作按钮", () => {
    const { container, unmount } = render({ isPending: true });

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(buttons(container)).toHaveLength(0);

    unmount();
  });

  it("无 deviceSession 且非 pending：不渲染账户操作", () => {
    const { container, unmount } = render({});
    expect(buttons(container)).toHaveLength(0);
    unmount();
  });
});
