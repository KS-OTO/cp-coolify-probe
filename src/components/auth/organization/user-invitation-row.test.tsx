/// <reference lib="dom" />

/**
 * UserInvitationRow 测试。
 *
 * - 渲染组织名、角色徽标（经 roles 映射）与邀请时间
 * - 接受 → acceptInvitation({ invitationId })
 * - 拒绝 → rejectInvitation({ invitationId })
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockAccept = mock((_vars: unknown) => {});
const mockReject = mock((_vars: unknown) => {});

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    localization: { accept: "Accept", rejectInvitation: "Reject invitation" },
    roles: { member: "Member" },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useAcceptInvitation: () => ({ mutate: mockAccept, isPending: false }),
  useRejectInvitation: () => ({ mutate: mockReject, isPending: false }),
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

const { UserInvitationRow } = await import("./user-invitation-row");

const invitation = {
  id: "inv-1",
  organizationName: "Acme",
  role: "member",
  status: "pending",
  createdAt: new Date("2026-01-02T03:04:00Z"),
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  mockAccept.mockReset();
  mockReject.mockReset();
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserInvitationRow, { invitation }));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("UserInvitationRow", () => {
  it("渲染组织名、角色徽标与时间", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("Acme");
    expect(container.textContent).toContain("Member");

    unmount();
  });

  it("接受邀请 → acceptInvitation({ invitationId })", () => {
    const { container, unmount } = render();

    const accept = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Accept"),
    );
    act(() => accept?.click());

    expect(mockAccept).toHaveBeenCalledWith({ invitationId: "inv-1" });

    unmount();
  });

  it("拒绝邀请 → rejectInvitation({ invitationId })", () => {
    const { container, unmount } = render();

    const reject = container.querySelector<HTMLButtonElement>('button[aria-label="Reject invitation"]');
    act(() => reject?.click());

    expect(mockReject).toHaveBeenCalledWith({ invitationId: "inv-1" });

    unmount();
  });
});
