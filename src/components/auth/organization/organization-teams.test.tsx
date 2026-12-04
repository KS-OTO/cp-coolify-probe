/// <reference lib="dom" />

/**
 * OrganizationTeams 测试。
 *
 * - 加载中：渲染 spinner
 * - 有团队：逐条渲染团队行与 Manage 按钮
 * - 无团队：渲染空态说明
 * - 达到 maximumTeams：渲染上限提示并禁用创建按钮
 * - 点击 Create team 打开团队对话框
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let teamsPending = false;
let teams: { id: string; name: string }[] = [];
let canCreate = true;
let maximumTeams: number | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { fieldRequired: "Required" },
      settings: { cancel: "Cancel", optional: "optional", saveChanges: "Save changes" },
    },
  }),
  useAuthPlugin: () => ({
    localization: {
      teams: "Teams",
      teamsDescription: "Group members into teams",
      createTeam: "Create team",
      renameTeam: "Rename team",
      manage: "Manage",
      team: "Team",
      noTeams: "No teams yet",
      noTeamsDescription: "Create your first team",
      teamLimitReached: "Team limit reached",
      teamMembers: "Team members",
      addTeamMember: "Add member",
      selectMember: "Select member",
      removeTeamMember: "Remove member",
      deleteTeam: "Delete team",
      deleteTeamDescription: "This removes the team",
      activeTeamRemovalDisabled: "Active team cannot be removed",
      lastTeamRemovalDisabled: "Last team cannot be removed",
      teamMemberLimitReached: "Member limit reached",
      teamCreated: "Team created",
      teamUpdated: "Team updated",
      teamDeleted: "Team deleted",
      name: "Name",
    },
    modelFields: { team: [] },
    teamPolicy: {
      allowRemovingAllTeams: true,
      maximumMembersPerTeam: undefined,
      maximumTeams,
    },
  }),
  useSession: () => ({ data: { user: { id: "u1" }, session: {} }, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: { id: "org-1", name: "Acme" }, isPending: false }),
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) => ({
    data: { success: options.permissions.team?.[0] === "create" ? canCreate : true },
    isPending: false,
  }),
  useListTeams: () => ({ data: teamsPending ? undefined : teams, isPending: teamsPending }),
  useListOrganizationMembers: () => ({ data: { members: [] }, isPending: false }),
  useListUserTeams: () => ({ data: [], isPending: false }),
  useListTeamMembers: () => ({ data: [], isPending: false }),
  useCreateTeam: () => ({ mutateAsync: mock(async () => ({})), isPending: false }),
  useUpdateTeam: () => ({ mutateAsync: mock(async () => ({})), isPending: false }),
  useRemoveTeam: () => ({ mutate: mock(() => {}), isPending: false }),
  useAddTeamMember: () => ({ mutate: mock(() => {}), isPending: false }),
  useRemoveTeamMember: () => ({ mutate: mock(() => {}), isPending: false }),
}));

const { OrganizationTeams } = await import("./organization-teams");

afterEach(() => {
  document.body.innerHTML = "";
  teamsPending = false;
  teams = [];
  canCreate = true;
  maximumTeams = undefined;
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationTeams));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationTeams", () => {
  it("加载中：渲染 spinner", () => {
    teamsPending = true;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Teams");
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    unmount();
  });

  it("有团队：渲染名称与 Manage 按钮", () => {
    teams = [
      { id: "t1", name: "Platform" },
      { id: "t2", name: "Growth" },
    ];
    const { container, unmount } = render();

    expect(container.textContent).toContain("Platform");
    expect(container.textContent).toContain("Growth");
    expect(
      Array.from(container.querySelectorAll("button")).filter((button) => button.textContent?.includes("Manage"))
        .length,
    ).toBe(2);

    unmount();
  });

  it("无团队：渲染空态说明", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("No teams yet");
    expect(container.textContent).toContain("Create your first team");

    unmount();
  });

  it("达到 maximumTeams：渲染上限提示并禁用创建", () => {
    teams = [{ id: "t1", name: "Platform" }];
    maximumTeams = 1;
    const { container, unmount } = render();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Team limit reached");
    const create = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Create team"),
    );
    expect(create?.disabled).toBe(true);

    unmount();
  });

  it("点击 Create team 打开团队对话框", () => {
    const { container, unmount } = render();

    const create = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Create team"),
    );
    act(() => create?.click());

    // 对话框经 portal 渲染，含名称输入
    expect(document.querySelector('input[name="name"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Group members into teams");

    unmount();
  });

  it("无 create 权限：不渲染创建入口", () => {
    canCreate = false;
    const { container, unmount } = render();

    expect(
      Array.from(container.querySelectorAll("button")).some((button) => button.textContent?.includes("Create team")),
    ).toBe(false);

    unmount();
  });
});
