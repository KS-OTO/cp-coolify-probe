/// <reference lib="dom" />

/**
 * SwitchAccountSubmenuItem 测试。
 *
 * - 渲染目标账户信息
 * - 点击 → setActiveSession（该会话 token）
 * - pending：菜单项禁用且渲染 spinner
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["token-2"].join("");

const mockSetActiveSession = mock(() => {});
const mockClear = mock(() => {});
const mockRefresh = mock(() => {});
let switchPending = false;

mock.module("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
mock.module("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: mockClear }) }));

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: {} }),
  useSession: () => ({ data: null, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: (_client: unknown, options?: { onSuccess?: () => void }) => ({
    mutate: (args: { sessionToken: string }) => {
      mockSetActiveSession(args);
      options?.onSuccess?.();
    },
    isPending: switchPending,
  }),
  useRevokeMultiSession: () => ({ mutate: mock(() => {}), isPending: false }),
  useListDeviceSessions: () => ({ data: [], isPending: false }),
}));

type StubProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean };

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenuItem: ({ children, onClick, disabled }: StubProps) =>
    React.createElement("button", { type: "button", onClick, disabled }, children),
}));

const { SwitchAccountSubmenuItem } = await import("./switch-account-submenu-item");

const deviceSession = {
  session: { id: "s2", token: TEST_FIXTURE_1 },
  user: { id: "u2", name: "Grace Hopper", email: "grace@example.com" },
};

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SwitchAccountSubmenuItem, { deviceSession }));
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
  mockSetActiveSession.mockReset();
  mockClear.mockReset();
  mockRefresh.mockReset();
  switchPending = false;
  document.body.innerHTML = "";
});

describe("SwitchAccountSubmenuItem", () => {
  it("渲染目标账户并切换会话", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("Grace Hopper");
    const item = container.querySelector("button");
    act(() => item?.click());
    expect(mockSetActiveSession).toHaveBeenCalledWith({ sessionToken: "token-2" });

    unmount();
  });

  it("切换进行中：菜单项禁用并渲染 spinner", () => {
    switchPending = true;
    const { container, unmount } = render();

    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    unmount();
  });
});
