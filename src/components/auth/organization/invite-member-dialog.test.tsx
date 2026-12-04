/// <reference lib="dom" />

/**
 * InviteMemberDialog 测试。
 *
 * - 渲染标题/邀请文案与邮箱输入，默认角色为 member
 * - 提交 → inviteMember({ email, organizationId, role: ["member"] })，成功后关闭
 * - 达到 invitationLimit：提交按钮禁用
 * - 无 invitation:create 权限：提交按钮禁用
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockInviteMember = mock(async (_vars: unknown) => ({}));

let canInvite: { success: boolean } | undefined = { success: true };
let pendingInvitationCount = 0;
let invitationLimit: number | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { email: "Email", invalidEmail: "Invalid email", fieldRequired: "Required" },
      settings: { cancel: "Cancel", optional: "optional" },
    },
  }),
  useAuthPlugin: () => ({
    allowMultipleRoles: false,
    dynamicAccessControl: undefined,
    invitationLimit,
    localization: {
      inviteMember: "Invite member",
      inviteMemberDescription: "Send an invitation",
      inviteMemberSuccess: "Invitation sent",
      role: "Role",
      selectRoles: "Select roles",
      team: "Team",
      selectTeam: "Select team",
    },
    modelFields: { invitation: [] },
    roles: { member: "Member", admin: "Admin" },
    teams: false,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: { id: "org-1", name: "Acme" }, isPending: false }),
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) =>
    options.permissions.invitation?.[0] === "create"
      ? { data: canInvite, isPending: false }
      : { data: { success: false }, isPending: false },
  useInviteMember: (_client: unknown, options?: { onSuccess?: () => void }) => ({
    mutateAsync: async (vars: unknown) => {
      const result = await mockInviteMember(vars);
      options?.onSuccess?.();
      return result;
    },
    isPending: false,
  }),
  useListOrganizationInvitations: () => ({
    data: Array.from({ length: pendingInvitationCount }, (_, index) => ({
      id: `inv-${index}`,
      status: "pending",
    })),
    isPending: false,
  }),
  useListRoles: () => ({ data: undefined, isPending: false }),
  useListTeams: () => ({ data: [], isPending: false }),
}));

const { InviteMemberDialog } = await import("./invite-member-dialog");

afterEach(() => {
  document.body.innerHTML = "";
  canInvite = { success: true };
  pendingInvitationCount = 0;
  invitationLimit = undefined;
  mockInviteMember.mockClear();
});

function render() {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(InviteMemberDialog, { onOpenChange, open: true }));
  });
  return {
    container,
    onOpenChange,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function submitButton() {
  return Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((button) => button.type === "submit");
}

describe("InviteMemberDialog", () => {
  it("渲染标题、邮箱输入与默认角色", () => {
    const { unmount } = render();

    expect(document.body.textContent).toContain("Invite member");
    expect(document.body.textContent).toContain("Send an invitation");
    expect(document.querySelector('input[name="email"]')).not.toBeNull();
    // 单选模式下 select 触发器展示默认角色标签
    expect(document.body.textContent).toContain("Member");

    unmount();
  });

  it("提交 → inviteMember({ email, organizationId, role }) 并关闭", async () => {
    const { onOpenChange, unmount } = render();

    const emailInput = document.querySelector<HTMLInputElement>('input[name="email"]');
    if (!emailInput) throw new Error("email input missing");
    setInputValue(emailInput, "  newbie@example.com  ");

    const form = document.querySelector("form");
    if (!form) throw new Error("form missing");

    await act(async () => {
      form.requestSubmit();
      await Promise.resolve();
    });

    expect(mockInviteMember).toHaveBeenCalledWith({
      email: "newbie@example.com",
      organizationId: "org-1",
      role: ["member"],
      teamId: undefined,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    unmount();
  });

  it("达到 invitationLimit：提交按钮禁用", () => {
    invitationLimit = 1;
    pendingInvitationCount = 1;
    const { unmount } = render();

    expect(submitButton()?.disabled).toBe(true);

    unmount();
  });

  it("无 invitation:create 权限：提交按钮禁用", () => {
    canInvite = { success: false };
    const { unmount } = render();

    expect(submitButton()?.disabled).toBe(true);

    unmount();
  });
});
