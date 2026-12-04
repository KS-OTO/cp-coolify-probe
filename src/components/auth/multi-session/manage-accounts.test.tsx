/// <reference lib="dom" />

/**
 * ManageAccounts 测试。
 *
 * - 标题 + 当前会话行 + 其他设备会话行（分隔符数量 = 行数 - 1）
 * - 设备会话加载中：仅一行骨架
 * - 无其他会话：只渲染当前会话
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["token-1"].join("");
const TEST_FIXTURE_2 = ["token-2"].join("");

type DeviceSession = {
  session: { id: string; userId: string; token: string };
  user: { id: string; name: string; email: string };
};

let sessionData: DeviceSession | null = null;
let deviceSessions: DeviceSession[] | undefined = [];
let listPending = false;

const currentSession: DeviceSession = {
  session: { id: "s1", userId: "u1", token: TEST_FIXTURE_1 },
  user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" },
};

const otherSession: DeviceSession = {
  session: { id: "s2", userId: "u2", token: TEST_FIXTURE_2 },
  user: { id: "u2", name: "Grace Hopper", email: "grace@example.com" },
};

mock.module("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
mock.module("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: () => {} }) }));

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { signOut: "Sign out" },
      settings: { revokeSessionSuccess: "Session revoked" },
    },
  }),
  useAuthPlugin: () => ({
    localization: { manageAccounts: "Manage accounts", switchAccount: "Switch account" },
  }),
  useSession: () => ({ data: sessionData, isPending: false }),
  // ManageAccount（被本组件间接渲染）使用：缺导出会让 mock.module 整体解析失败
  useSignOut: () => ({ mutate: () => {}, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useListDeviceSessions: () => ({ data: deviceSessions, isPending: listPending }),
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

const { ManageAccounts } = await import("./manage-accounts");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ManageAccounts));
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
  sessionData = currentSession;
  deviceSessions = [];
  listPending = false;
  document.body.innerHTML = "";
});

describe("ManageAccounts", () => {
  it("渲染标题与当前会话行（含分隔符分组）", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("Manage accounts");
    expect(container.textContent).toContain("Ada Lovelace");
    // 当前会话 → signOut 按钮
    expect(
      Array.from(container.querySelectorAll("button")).some((button) => button.textContent?.includes("Sign out")),
    ).toBe(true);

    unmount();
  });

  it("列出其他设备会话（每行之间一个分隔符）", () => {
    deviceSessions = [currentSession, otherSession];
    const { container, unmount } = render();

    expect(container.textContent).toContain("Grace Hopper");
    expect(container.querySelectorAll('[data-slot="item"]').length).toBe(2);
    expect(container.querySelectorAll('[data-slot="item-separator"]').length).toBe(1);

    unmount();
  });

  it("设备会话加载中：占位骨架", () => {
    listPending = true;
    deviceSessions = undefined;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain("Grace Hopper");

    unmount();
  });

  it("无当前会话且非加载：只渲染一行空占位", () => {
    sessionData = null;
    deviceSessions = undefined;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="item"]').length).toBe(1);
    expect(container.querySelectorAll("button")).toHaveLength(0);

    unmount();
  });
});
