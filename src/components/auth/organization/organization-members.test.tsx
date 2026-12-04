/// <reference lib="dom" />

/**
 * OrganizationMembers 测试。
 *
 * - 加载中：渲染骨架行
 * - 有 invitation:create 权限：渲染邀请入口
 * - 渲染成员行（成员数据来自 useListOrganizationMembers）
 * - 未分页：渲染搜索框；pageSize 模式：不渲染搜索框（服务端分页）
 * - 成员数超过一页：渲染分页控件
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let membersPending = false;
let canInvite = true;
let membersError: Error | undefined;
let members: { id: string; userId: string; role: string; user: { name: string } }[] = [];
let total = 0;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      settings: { cancel: "Cancel" },
      errors: { generic: "Something went wrong. Please try again." },
    },
  }),
  useAuthPlugin: () => ({
    creatorRole: "owner",
    localization: {
      members: "Members",
      inviteMember: "Invite member",
      role: "Role",
      all: "All",
      search: "Search",
      clear: "Clear",
      member: "Member",
      actions: "Actions",
      teams: "Teams",
      removeSelectedMembers: "Remove selected members",
      removeSelectedMembersDescription: "This removes the selected members",
      selectedCount: "{{count}} selected",
      membersRemoved: "{{count}} members removed",
      paginationRange: "{{from}}–{{to}} of {{total}}",
      pageOf: "Page {{page}} of {{pages}}",
      rowsPerPage: "Rows per page",
      firstPage: "First page",
      previousPage: "Previous page",
      nextPage: "Next page",
      lastPage: "Last page",
    },
    membershipLimit: undefined,
    roles: { member: "Member", owner: "Owner" },
    teams: false,
  }),
  useSession: () => ({ data: { user: { id: "u1" } }, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: { id: "org-1", name: "Acme" }, isPending: false }),
  useActiveMemberRole: () => ({ data: { role: "owner" } }),
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) => {
    if (options.permissions.invitation?.[0] === "create") {
      return { data: { success: canInvite }, isPending: false };
    }
    if (options.permissions.member?.[0] === "delete") {
      return { data: { success: true }, isPending: false };
    }
    return { data: { success: false }, isPending: false };
  },
  useListOrganizationMembers: () => ({
    data: membersPending ? undefined : { members, total },
    isPending: membersPending,
    error: membersError,
  }),
  useRemoveMember: () => ({ mutateAsync: mock(async () => ({})), isPending: false }),
}));

mock.module("./organization-member-row", () => ({
  OrganizationMemberRow: ({ member }: { member: { user: { name: string } } }) =>
    React.createElement("div", { "data-testid": "member-row" }, member.user.name),
}));

mock.module("./organization-member-row-skeleton", () => ({
  OrganizationMemberRowSkeleton: () => React.createElement("div", { "data-testid": "member-skeleton" }),
}));

mock.module("./invite-member-dialog", () => ({
  InviteMemberDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "invite-dialog", "data-open": String(open) }),
}));

const { OrganizationMembers } = await import("./organization-members");

afterEach(() => {
  document.body.innerHTML = "";
  membersPending = false;
  canInvite = true;
  membersError = undefined;
  members = [];
  total = 0;
  window.history.replaceState({}, "", "/");
});

function render(props: React.ComponentProps<typeof OrganizationMembers> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationMembers, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationMembers", () => {
  it("加载中：渲染骨架行且无成员行", () => {
    membersPending = true;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Members");
    expect(container.querySelector('[data-testid="table-row-skeleton"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="member-row"]')).toBeNull();

    unmount();
  });

  it("成员查询失败：显示错误提示并隐藏成员行（不静默空操作）", () => {
    membersError = new Error("list-members 500");
    const { container, unmount } = render();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Something went wrong");
    expect(container.querySelector('[data-testid="member-row"]')).toBeNull();
    expect(container.querySelector('[data-testid="member-skeleton"]')).toBeNull();

    unmount();
  });

  it("有邀请权限：点击邀请按钮打开对话框", () => {
    members = [{ id: "m1", userId: "u1", role: "owner", user: { name: "Ada" } }];
    total = 1;
    const { container, unmount } = render();

    const invite = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Invite member"),
    );
    expect(invite).not.toBeUndefined();
    expect(container.querySelector('[data-testid="invite-dialog"]')?.getAttribute("data-open")).toBe("false");

    act(() => invite?.click());
    expect(container.querySelector('[data-testid="invite-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  it("无邀请权限：不渲染邀请入口与对话框", () => {
    canInvite = false;
    members = [{ id: "m1", userId: "u1", role: "owner", user: { name: "Ada" } }];
    total = 1;
    const { container, unmount } = render();

    expect(
      Array.from(container.querySelectorAll("button")).some((button) => button.textContent?.includes("Invite member")),
    ).toBe(false);
    expect(container.querySelector('[data-testid="invite-dialog"]')).toBeNull();

    unmount();
  });

  it("渲染成员行", () => {
    members = [
      { id: "m1", userId: "u1", role: "owner", user: { name: "Ada" } },
      { id: "m2", userId: "u2", role: "member", user: { name: "Grace" } },
    ];
    total = 2;
    const { container, unmount } = render();

    const rows = Array.from(container.querySelectorAll('[data-testid="member-row"]')).map((row) => row.textContent);
    expect(rows).toEqual(["Ada", "Grace"]);

    unmount();
  });

  it("未分页：渲染搜索框；分页模式不渲染", () => {
    members = [{ id: "m1", userId: "u1", role: "owner", user: { name: "Ada" } }];
    total = 1;

    const unpaged = render();
    expect(unpaged.container.querySelector('input[type="search"]')).not.toBeNull();
    unpaged.unmount();

    const paged = render({ pageSize: 10 });
    expect(paged.container.querySelector('input[type="search"]')).toBeNull();
    paged.unmount();
  });

  it("渲染分页范围文案（按可见行数计算到）", () => {
    members = [{ id: "m1", userId: "u1", role: "owner", user: { name: "Ada" } }];
    total = 1;
    const { container, unmount } = render();

    expect(container.textContent).toContain("1–1 of 1");
    expect(container.textContent).toContain("Rows per page: 10");

    unmount();
  });

  it("pageSize 非正整数：抛出 RangeError", () => {
    expect(() => render({ pageSize: 0 })).toThrow(RangeError);
  });
});
