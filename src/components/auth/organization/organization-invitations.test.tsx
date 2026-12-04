/// <reference lib="dom" />

/**
 * OrganizationInvitations 测试。
 *
 * - 加载中：渲染骨架行
 * - 无邀请：渲染空态；有 create 权限时空态邀请按钮打开对话框
 * - 有邀请：逐条渲染邀请行
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let invitations: { id: string; email: string; status: string }[] | undefined = [];
let invitationsPending = false;
let canInvite = true;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { email: "Email" },
      settings: { cancel: "Cancel" },
    },
  }),
  useAuthPlugin: () => ({
    localization: {
      invitations: "Invitations",
      inviteMember: "Invite member",
      role: "Role",
      status: "Status",
      all: "All",
      search: "Search",
      clear: "Clear",
      invitedAt: "Invited at",
      actions: "Actions",
      pending: "Pending",
      accepted: "Accepted",
      rejected: "Rejected",
      canceled: "Canceled",
      noInvitations: "No pending invitations",
      organizationInvitationsEmptyDescription: "Invite teammates",
      cancelSelectedInvitations: "Cancel selected invitations",
      cancelSelectedInvitationsDescription: "This cancels the selected invitations",
      selectedCount: "{{count}} selected",
      invitationsCanceled: "{{count}} invitations canceled",
      paginationRange: "{{from}}–{{to}} of {{total}}",
      pageOf: "Page {{page}} of {{pages}}",
      rowsPerPage: "Rows per page",
      firstPage: "First page",
      previousPage: "Previous page",
      nextPage: "Next page",
      lastPage: "Last page",
    },
    roles: { member: "Member" },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) => {
    if (options.permissions.invitation?.[0] === "create") {
      return { data: { success: canInvite }, isPending: false };
    }
    return { data: { success: false }, isPending: false };
  },
  useListOrganizationInvitations: () => ({
    data: invitations,
    isPending: invitationsPending,
  }),
  useCancelInvitation: () => ({ mutateAsync: mock(async () => ({})), isPending: false }),
}));

mock.module("./organization-invitation-row", () => ({
  OrganizationInvitationRow: ({ invitation }: { invitation: { email: string } }) =>
    React.createElement("div", { "data-testid": "invitation-row" }, invitation.email),
}));

mock.module("./organization-invitation-row-skeleton", () => ({
  OrganizationInvitationRowSkeleton: () => React.createElement("div", { "data-testid": "invitation-skeleton" }),
}));

mock.module("./invite-member-dialog", () => ({
  InviteMemberDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "invite-dialog", "data-open": String(open) }),
}));

const { OrganizationInvitations } = await import("./organization-invitations");

afterEach(() => {
  document.body.innerHTML = "";
  invitations = [];
  invitationsPending = false;
  canInvite = true;
  window.history.replaceState({}, "", "/");
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationInvitations));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationInvitations", () => {
  it("加载中：渲染骨架行", () => {
    invitationsPending = true;
    invitations = undefined;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Invitations");
    expect(container.querySelector('[data-testid="table-row-skeleton"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="invitation-row"]')).toBeNull();

    unmount();
  });

  it("无邀请：渲染空态，邀请按钮打开对话框", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("No pending invitations");

    const invite = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Invite member"),
    );
    expect(invite).not.toBeUndefined();
    act(() => invite?.click());

    expect(container.querySelector('[data-testid="invite-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  it("有邀请：逐条渲染邀请行", () => {
    invitations = [
      { id: "i1", email: "a@example.com", status: "pending" },
      { id: "i2", email: "b@example.com", status: "pending" },
    ];
    const { container, unmount } = render();

    const rows = Array.from(container.querySelectorAll('[data-testid="invitation-row"]')).map((row) => row.textContent);
    expect(rows).toEqual(["a@example.com", "b@example.com"]);

    unmount();
  });

  it("无 create 权限：空态不渲染邀请按钮", () => {
    canInvite = false;
    const { container, unmount } = render();

    expect(
      Array.from(container.querySelectorAll("button")).some((button) => button.textContent?.includes("Invite member")),
    ).toBe(false);
    expect(container.querySelector('[data-testid="invite-dialog"]')).toBeNull();

    unmount();
  });
});
