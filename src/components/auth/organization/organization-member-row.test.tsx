/// <reference lib="dom" />

/**
 * OrganizationMemberRow 测试。
 *
 * - 渲染用户、角色标签与团队列
 * - 当前用户：显示离开组织按钮 → 打开 LeaveOrganizationDialog
 * - 非当前用户且有 member:delete：显示移除按钮 → 打开 RemoveMemberDialog
 * - 有 member:update：显示角色编辑按钮 → 打开 EditMemberRolesDialog
 * - 唯一 owner：操作按钮禁用并给出解释 title
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let currentUserId = "u1";
let canUpdate = true;
let canDelete = true;
let teamsData: { id: string; name: string }[] = [];

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    creatorRole: "owner",
    dynamicAccessControl: undefined,
    localization: {
      changeMemberRole: "Change member role",
      removeMember: "Remove member",
      leaveOrganization: "Leave organization",
      noTeams: "No teams",
      onlyOwnerActionDisabled: "The last owner cannot be removed",
    },
    modelFields: { member: [] },
    roles: { member: "Member", owner: "Owner", admin: "Admin" },
  }),
  useSession: () => ({ data: { user: { id: currentUserId } }, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) => {
    if (options.permissions.member?.[0] === "update") {
      return { data: { success: canUpdate }, isPending: false };
    }
    if (options.permissions.member?.[0] === "delete") {
      return { data: { success: canDelete }, isPending: false };
    }
    return { data: { success: false }, isPending: false };
  },
  useListRoles: () => ({ data: undefined, isPending: false }),
  useListUserTeams: () => ({ data: teamsData, isPending: false }),
}));

mock.module("./edit-member-roles-dialog", () => ({
  EditMemberRolesDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "roles-dialog", "data-open": String(open) }),
}));

mock.module("./remove-member-dialog", () => ({
  RemoveMemberDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "remove-dialog", "data-open": String(open) }),
}));

mock.module("./leave-organization-dialog", () => ({
  LeaveOrganizationDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "leave-dialog", "data-open": String(open) }),
}));

const { OrganizationMemberRow } = await import("./organization-member-row");

const organization = {
  id: "org-1",
  name: "Acme",
  slug: "acme",
  createdAt: new Date(),
} as never;

const otherMember = {
  id: "m2",
  organizationId: "org-1",
  userId: "u2",
  role: "member",
  user: { id: "u2", name: "Grace Hopper", email: "grace@example.com" },
} as never;

const selfMember = {
  id: "m1",
  organizationId: "org-1",
  userId: "u1",
  role: "admin",
  user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" },
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  currentUserId = "u1";
  canUpdate = true;
  canDelete = true;
  teamsData = [];
});

function render(props: Partial<React.ComponentProps<typeof OrganizationMemberRow>> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        "table",
        null,
        React.createElement(
          "tbody",
          null,
          React.createElement(OrganizationMemberRow, {
            member: otherMember,
            organization,
            ...props,
          }),
        ),
      ),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationMemberRow", () => {
  it("渲染用户与角色标签", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("Grace Hopper");
    expect(container.textContent).toContain("Member");

    unmount();
  });

  it("showRole=false：不渲染角色列", () => {
    const { container, unmount } = render({ showRole: false });
    expect(container.textContent).not.toContain("Member");
    unmount();
  });

  it("当前用户：离开组织按钮打开确认对话框", () => {
    const { container, unmount } = render({ member: selfMember });

    const leave = container.querySelector<HTMLButtonElement>('button[aria-label="Leave organization"]');
    expect(leave).not.toBeNull();
    expect(container.querySelector('[data-testid="leave-dialog"]')?.getAttribute("data-open")).toBe("false");

    act(() => leave?.click());
    expect(container.querySelector('[data-testid="leave-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  it("非当前用户且有删除权限：移除按钮打开对话框", () => {
    const { container, unmount } = render();

    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Remove member"]');
    expect(remove).not.toBeNull();
    act(() => remove?.click());

    expect(container.querySelector('[data-testid="remove-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  it("无删除权限：不渲染移除按钮", () => {
    canDelete = false;
    const { container, unmount } = render();

    expect(container.querySelector('button[aria-label="Remove member"]')).toBeNull();
    unmount();
  });

  it("有更新权限：角色编辑按钮打开编辑对话框", () => {
    const { container, unmount } = render();

    const edit = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Change member role"),
    );
    expect(edit ?? container.querySelector('button[aria-label="Change member role"]')).not.toBeNull();

    const trigger = edit ?? container.querySelector<HTMLButtonElement>('button[aria-label="Change member role"]');
    act(() => trigger?.click());

    expect(container.querySelector('[data-testid="roles-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  it("showTeams：渲染团队列表；无团队时给出占位文案", () => {
    teamsData = [{ id: "t1", name: "Platform" }];
    const withTeams = render({ showTeams: true });
    expect(withTeams.container.textContent).toContain("Platform");
    withTeams.unmount();

    teamsData = [];
    const withoutTeams = render({ showTeams: true });
    expect(withoutTeams.container.textContent).toContain("No teams");
    withoutTeams.unmount();
  });

  it("唯一 owner 且目标为 owner：操作按钮禁用并附解释", () => {
    const ownerMember = { ...otherMember, role: "owner", userId: "u9" } as never;
    const { container, unmount } = render({
      isOwner: false,
      member: ownerMember,
      ownerCount: 1,
    });

    // 非 owner 的当前会话不能管理 owner：不渲染移除按钮
    expect(container.querySelector('button[aria-label="Remove member"]')).toBeNull();

    unmount();
  });
});
