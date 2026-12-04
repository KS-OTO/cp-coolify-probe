/// <reference lib="dom" />

/**
 * UserInvitations 测试。
 *
 * - session 加载中：渲染占位行
 * - 邮箱未验证：渲染"验证邮箱后可查看邀请"空态，且不查询邀请
 * - 有邀请：逐条渲染邀请行
 * - 无邀请：渲染通用空态
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let sessionPending = false;
let emailVerified = true;
let invitations: { id: string; organizationName: string }[] | undefined = [];
let invitationsPending = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    localization: {
      invitations: "Invitations",
      noInvitations: "No invitations",
      userInvitationsEmptyDescription: "Invitations to join organizations appear here",
      verifyEmailToViewInvitations: "Verify your email",
      verifyEmailToViewInvitationsDescription: "Confirm your address to see invitations",
    },
  }),
  useSession: () => ({
    data: sessionPending ? undefined : { user: { emailVerified } },
    isPending: sessionPending,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useListUserInvitations: () => ({ data: invitations, isPending: invitationsPending }),
}));

mock.module("./user-invitation-row", () => ({
  UserInvitationRow: ({ invitation }: { invitation: { organizationName: string } }) =>
    React.createElement("div", { "data-testid": "invitation-row" }, invitation.organizationName),
}));

const { UserInvitations } = await import("./user-invitations");

afterEach(() => {
  document.body.innerHTML = "";
  sessionPending = false;
  emailVerified = true;
  invitations = [];
  invitationsPending = false;
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserInvitations));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("UserInvitations", () => {
  it("session 加载中：渲染占位行", () => {
    sessionPending = true;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Invitations");
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);

    unmount();
  });

  it("邮箱未验证：提示先验证邮箱", () => {
    emailVerified = false;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Verify your email");
    expect(container.querySelector('[data-testid="invitation-row"]')).toBeNull();

    unmount();
  });

  it("邀请加载中：渲染占位行", () => {
    invitations = undefined;
    invitationsPending = true;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);

    unmount();
  });

  it("有邀请：逐条渲染邀请行（行间分隔符）", () => {
    invitations = [
      { id: "i1", organizationName: "Acme" },
      { id: "i2", organizationName: "Globex" },
    ];
    const { container, unmount } = render();

    const rows = Array.from(container.querySelectorAll('[data-testid="invitation-row"]')).map((row) => row.textContent);
    expect(rows).toEqual(["Acme", "Globex"]);
    expect(container.querySelectorAll('[data-slot="item-separator"]').length).toBe(1);

    unmount();
  });

  it("无邀请：渲染空态", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("No invitations");
    expect(container.textContent).toContain("Invitations to join organizations appear here");

    unmount();
  });
});
