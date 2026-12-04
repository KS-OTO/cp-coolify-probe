/// <reference lib="dom" />

/**
 * SwitchAccountSubmenuContent 测试。
 *
 * - 加载中：当前账户行显示骨架，且不渲染"当前"打勾
 * - 加载完成：当前账户打勾、其他会话列出、点击其他会话切换激活会话
 * - "添加账户"→ navigate auth.signIn
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["token-1"].join("");
const TEST_FIXTURE_2 = ["token-2"].join("");

const mockNavigate = mock(() => {});
const mockSetActiveSession = mock(() => {});

type DeviceSession = {
  session: { id: string; token: string };
  user: { id: string; name: string; email: string };
};

const currentSession = {
  session: { id: "s1", userId: "u1", token: TEST_FIXTURE_1 },
  user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" },
};

const otherSession: DeviceSession = {
  session: { id: "s2", token: TEST_FIXTURE_2 },
  user: { id: "u2", name: "Grace Hopper", email: "grace@example.com" },
};

let deviceSessions: DeviceSession[] | undefined;
let listPending = false;

mock.module("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
mock.module("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: () => {} }) }));

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: {},
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
    navigate: mockNavigate,
  }),
  useAuthPlugin: () => ({ localization: { addAccount: "Add account" } }),
  useSession: () => ({ data: currentSession, isPending: false }),
  useSignOut: () => ({ mutate: () => {}, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useListDeviceSessions: () => ({ data: deviceSessions, isPending: listPending }),
  useSetActiveSession: () => ({ mutate: mockSetActiveSession, isPending: false }),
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

const { SwitchAccountSubmenuContent } = await import("./switch-account-submenu-content");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SwitchAccountSubmenuContent));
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
  mockSetActiveSession.mockReset();
  deviceSessions = undefined;
  listPending = false;
  document.body.innerHTML = "";
});

describe("SwitchAccountSubmenuContent", () => {
  it("加载中：当前账户行显示骨架、无打勾", () => {
    listPending = true;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(container.querySelector(".lucide-check")).toBeNull();

    unmount();
  });

  it("加载完成：当前账户打勾 + 其他会话列出", () => {
    deviceSessions = [otherSession];
    const { container, unmount } = render();

    expect(container.querySelector(".lucide-check")).not.toBeNull();
    expect(container.textContent).toContain("Grace Hopper");
    expect(container.textContent).toContain("Ada Lovelace");

    unmount();
  });

  it("点击其他会话 → setActiveSession(sessionToken)", () => {
    deviceSessions = [otherSession];
    const { container, unmount } = render();

    const other = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Grace Hopper"),
    );
    act(() => other?.click());

    expect(mockSetActiveSession).toHaveBeenCalledWith({ sessionToken: "token-2" });

    unmount();
  });

  it("添加账户 → navigate auth.signIn", () => {
    deviceSessions = [];
    const { container, unmount } = render();

    const addAccount = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Add account"),
    );
    act(() => addAccount?.click());

    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in" });

    unmount();
  });
});
