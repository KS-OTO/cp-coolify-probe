/// <reference lib="dom" />

/**
 * SwitchAccountSubmenu 测试。
 *
 * - 无会话：不渲染
 * - 有会话：渲染"切换账户"触发器 + 子菜单内容（当前账户打勾、添加入口）
 * - 子菜单"添加账户"→ navigate 到 auth.signIn
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["token-1"].join("");

const mockNavigate = mock(() => {});

let sessionData: {
  session: { id: string };
  user: { id: string; name: string; email: string };
} | null = null;

const deviceSessions = [
  {
    session: { id: "s1", userId: "u1", token: TEST_FIXTURE_1 },
    user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" },
  },
];

mock.module("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
mock.module("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: () => {} }) }));

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: {},
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
    navigate: mockNavigate,
  }),
  useAuthPlugin: () => ({
    localization: { switchAccount: "Switch account", addAccount: "Add account" },
  }),
  useSession: () => ({ data: sessionData, isPending: false }),
  // ManageAccount（被本组件间接渲染）使用：缺导出会让 mock.module 整体解析失败
  useSignOut: () => ({ mutate: () => {}, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useListDeviceSessions: () => ({ data: deviceSessions, isPending: false }),
  useSetActiveSession: () => ({ mutate: mock(() => {}), isPending: false }),
  useRevokeMultiSession: () => ({ mutate: mock(() => {}), isPending: false }),
}));

type StubProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean };

function slot(name: string, children?: React.ReactNode) {
  return React.createElement("div", { "data-slot": name }, children);
}

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuPortal: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled }: StubProps) =>
    React.createElement("button", { type: "button", disabled }, children),
  DropdownMenuContent: ({ children }: StubProps) => slot("dropdown-menu-content", children),
  DropdownMenuGroup: ({ children }: StubProps) => slot("dropdown-menu-group", children),
  DropdownMenuLabel: ({ children }: StubProps) => slot("dropdown-menu-label", children),
  DropdownMenuItem: ({ children, onClick }: StubProps) =>
    React.createElement("button", { type: "button", onClick }, children),
  DropdownMenuCheckboxItem: ({ children }: StubProps) => React.createElement("button", { type: "button" }, children),
  DropdownMenuRadioGroup: ({ children }: StubProps) => slot("dropdown-menu-radio-group", children),
  DropdownMenuRadioItem: ({ children }: StubProps) => React.createElement("button", { type: "button" }, children),
  DropdownMenuSeparator: () => React.createElement("hr", { "data-slot": "dropdown-menu-separator" }),
  DropdownMenuShortcut: ({ children }: StubProps) => slot("dropdown-menu-shortcut", children),
  DropdownMenuSub: ({ children }: StubProps) => slot("dropdown-menu-sub", children),
  DropdownMenuSubTrigger: ({ children }: StubProps) => slot("dropdown-menu-sub-trigger", children),
  DropdownMenuSubContent: ({ children }: StubProps) => slot("dropdown-menu-sub-content", children),
}));

const { SwitchAccountSubmenu } = await import("./switch-account-submenu");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SwitchAccountSubmenu));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  mockNavigate.mockReset();
  sessionData = null;
  document.body.innerHTML = "";
});

describe("SwitchAccountSubmenu", () => {
  it("无会话时不渲染", () => {
    const { container, unmount } = render();
    expect(container.querySelector('[data-slot="dropdown-menu-sub"]')).toBeNull();
    expect(container.textContent).toBe("");
    unmount();
  });

  it("有会话：渲染触发器与子菜单内容", () => {
    sessionData = {
      session: { id: "s1" },
      user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" },
    };
    const { container, unmount } = render();

    expect(container.querySelector('[data-slot="dropdown-menu-sub-trigger"]')?.textContent).toContain("Switch account");
    expect(container.querySelector('[data-slot="dropdown-menu-sub-content"]')).not.toBeNull();
    // 当前账户行 + 添加入口
    expect(container.textContent).toContain("Add account");

    unmount();
  });

  it("添加账户 → navigate 到 auth.signIn", () => {
    sessionData = {
      session: { id: "s1" },
      user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" },
    };
    const { container, unmount } = render();

    const addAccount = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Add account"),
    );
    act(() => addAccount?.click());

    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });

    unmount();
  });
});
