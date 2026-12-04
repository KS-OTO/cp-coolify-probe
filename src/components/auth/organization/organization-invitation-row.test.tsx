/// <reference lib="dom" />

/**
 * OrganizationInvitationRow 测试。
 *
 * - 权限查询中：渲染骨架行
 * - 渲染邮箱/角色/状态徽标（show* 开关控制列）
 * - 有 invitation:create 权限且 pending：显示重发按钮
 * - 有 invitation:cancel 权限且 pending：显示取消按钮；点击 → cancelInvitation({ invitationId })
 * - 非 pending：不显示操作按钮
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockCancelInvitation = mock((_vars: unknown) => {});
const mockResendInvitation = mock((_vars: unknown) => {});

let permissionPending = false;
let canCancel = true;
let canInvite = true;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    localization: {
      pending: "Pending",
      accepted: "Accepted",
      rejected: "Rejected",
      canceled: "Canceled",
      resendInvitation: "Resend invitation",
      cancelInvitation: "Cancel invitation",
      invitationResent: "Invitation resent",
    },
    modelFields: { invitation: [] },
    roles: { member: "Member" },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) => {
    if (permissionPending) return { data: undefined, isPending: true };
    if (options.permissions.invitation?.[0] === "cancel") {
      return { data: { success: canCancel }, isPending: false };
    }
    return { data: { success: canInvite }, isPending: false };
  },
  useCancelInvitation: () => ({ mutate: mockCancelInvitation, isPending: false }),
  useInviteMember: () => ({ mutate: mockResendInvitation, isPending: false }),
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", options).format(value),
    formatNumber: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat("en-US", options).format(value),
    formatRelativeTime: (date: Date | number) => new Date(date).toISOString(),
  }),
}));

const { OrganizationInvitationRow } = await import("./organization-invitation-row");

const invitation = {
  id: "inv-1",
  email: "invitee@example.com",
  organizationId: "org-1",
  role: "member",
  status: "pending",
  createdAt: new Date("2026-01-02T03:04:00Z"),
  expiresAt: new Date("2026-02-01T00:00:00Z"),
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  permissionPending = false;
  canCancel = true;
  canInvite = true;
  mockCancelInvitation.mockReset();
  mockResendInvitation.mockReset();
});

function render(props: Partial<React.ComponentProps<typeof OrganizationInvitationRow>> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        "table",
        null,
        React.createElement("tbody", null, React.createElement(OrganizationInvitationRow, { invitation, ...props })),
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

describe("OrganizationInvitationRow", () => {
  it("权限查询中：渲染骨架行", () => {
    permissionPending = true;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain("invitee@example.com");

    unmount();
  });

  it("渲染邮箱、角色与状态徽标", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("invitee@example.com");
    expect(container.textContent).toContain("Member");
    expect(container.textContent).toContain("Pending");

    unmount();
  });

  it("show* 开关关闭对应列", () => {
    const { container, unmount } = render({
      showCreatedAt: false,
      showEmail: false,
      showRole: false,
      showStatus: false,
    });

    expect(container.textContent).not.toContain("invitee@example.com");
    expect(container.textContent).not.toContain("Pending");

    unmount();
  });

  it("有权限的 pending 邀请：重发与取消按钮", () => {
    const { container, unmount } = render();

    expect(container.querySelector('button[aria-label="Resend invitation"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Cancel invitation"]')).not.toBeNull();

    unmount();
  });

  it("取消邀请 → cancelInvitation({ invitationId })", () => {
    const { container, unmount } = render();

    const cancel = container.querySelector<HTMLButtonElement>('button[aria-label="Cancel invitation"]');
    act(() => cancel?.click());

    expect(mockCancelInvitation).toHaveBeenCalledWith({ invitationId: "inv-1" });

    unmount();
  });

  it("重发邀请 → inviteMember({ resend: true, email, organizationId, role })", () => {
    const { container, unmount } = render();

    const resend = container.querySelector<HTMLButtonElement>('button[aria-label="Resend invitation"]');
    act(() => resend?.click());

    expect(mockResendInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "invitee@example.com",
        organizationId: "org-1",
        resend: true,
        role: "member",
      }),
    );

    unmount();
  });

  it("非 pending：不渲染操作按钮", () => {
    const { container, unmount } = render({
      invitation: { ...invitation, status: "accepted" } as never,
    });

    expect(container.querySelector('button[aria-label="Cancel invitation"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Resend invitation"]')).toBeNull();

    unmount();
  });
});
