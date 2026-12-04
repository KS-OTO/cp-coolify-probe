/// <reference lib="dom" />

/**
 * TeamSwitcher 测试。
 *
 * - 默认触发器：未选中团队时显示 selectTeam 文案
 * - 选中团队：显示团队名
 * - 列表：allTeams 清除项 + 团队项；点击团队 → onTeamChange(team)
 * - syncSession：选择后同步 setActiveTeam；allowClear=false 时不渲染清除项
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockSetActiveTeam = mock(() => {});

let teamsData: { id: string; name: string }[] = [];
let teamsPending = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    localization: {
      selectTeam: "Select team",
      allTeams: "All teams",
      noTeams: "No teams",
    },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useListUserTeams: () => ({ data: teamsData, isPending: teamsPending }),
  useSetActiveTeam: () => ({ mutate: mockSetActiveTeam, isPending: false }),
}));

type StubProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean };

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled }: StubProps) =>
    React.createElement("button", { type: "button", disabled }, children),
  DropdownMenuContent: ({ children }: StubProps) =>
    React.createElement("div", { "data-slot": "dropdown-menu-content" }, children),
  DropdownMenuItem: ({ children, onClick }: StubProps) =>
    React.createElement("button", { type: "button", onClick }, children),
}));

const { TeamSwitcher } = await import("./team-switcher");

afterEach(() => {
  document.body.innerHTML = "";
  teamsData = [];
  teamsPending = false;
  mockSetActiveTeam.mockReset();
});

function render(props: Partial<React.ComponentProps<typeof TeamSwitcher>> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(TeamSwitcher, { organizationId: "org-1", ...props }));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function menuItems(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-content"] button'));
}

describe("TeamSwitcher", () => {
  it("未选中团队：触发器显示 selectTeam", () => {
    const { container, unmount } = render();
    expect(container.querySelector("button")?.textContent).toContain("Select team");
    unmount();
  });

  it("选中团队：触发器显示团队名", () => {
    teamsData = [{ id: "t1", name: "Platform" }];
    const { container, unmount } = render({ teamId: "t1" });

    expect(container.querySelector("button")?.textContent).toContain("Platform");

    unmount();
  });

  it("加载中：触发器禁用并渲染骨架", () => {
    teamsPending = true;
    const { container, unmount } = render();

    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();

    unmount();
  });

  it("列表包含 allTeams 与团队项；点击团队 → onTeamChange", () => {
    teamsData = [
      { id: "t1", name: "Platform" },
      { id: "t2", name: "Growth" },
    ];
    const onTeamChange = mock(() => {});
    const { container, unmount } = render({ onTeamChange });

    const labels = menuItems(container).map((item) => item.textContent);
    expect(labels).toContain("All teams");
    expect(labels).toContain("Platform");
    expect(labels).toContain("Growth");

    const growth = menuItems(container).find((item) => item.textContent === "Growth");
    act(() => growth?.click());
    expect(onTeamChange).toHaveBeenCalledWith({ id: "t2", name: "Growth" });

    unmount();
  });

  it("syncSession：选择后同步激活团队；allTeams 清除为 null", () => {
    teamsData = [{ id: "t1", name: "Platform" }];
    const { container, unmount } = render({ syncSession: true });

    const platform = menuItems(container).find((item) => item.textContent === "Platform");
    act(() => platform?.click());
    expect(mockSetActiveTeam).toHaveBeenLastCalledWith({ organizationId: "org-1", teamId: "t1" });

    const allTeams = menuItems(container).find((item) => item.textContent === "All teams");
    act(() => allTeams?.click());
    expect(mockSetActiveTeam).toHaveBeenLastCalledWith({ organizationId: "org-1", teamId: null });

    unmount();
  });

  it("allowClear=false：不渲染 allTeams 项", () => {
    const { container, unmount } = render({ allowClear: false });
    expect(menuItems(container).map((item) => item.textContent)).not.toContain("All teams");
    unmount();
  });

  it("无团队：渲染 noTeams 提示", () => {
    const { container, unmount } = render();
    expect(container.textContent).toContain("No teams");
    unmount();
  });
});
