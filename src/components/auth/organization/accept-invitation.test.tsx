/// <reference lib="dom" />

/**
 * AcceptInvitation 测试。
 *
 * - session 加载中：渲染骨架
 * - 有效邀请：渲染组织名/角色，接受与拒绝按钮分别触发 mutation
 * - 过期/已处理邀请：渲染不可用提示与返回按钮（navigate）
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockAccept = mock((_vars: unknown) => {});
const mockReject = mock((_vars: unknown) => {});

let sessionPending = false;
let invitation:
  | {
      id: string;
      status: string;
      role: string;
      expiresAt: string;
      organizationName?: string;
    }
  | undefined;
let invitationPending = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    redirectTo: "/dashboard",
    navigate: mockNavigate,
  }),
  useAuthPlugin: () => ({
    localization: {
      organization: "Organization",
      member: "Member",
      accept: "Accept",
      rejectInvitation: "Reject",
      return: "Return",
      acceptInvitationTitle: "You have been invited",
      acceptInvitationDescription: "Join {{organization}} as {{role}}",
      invitationUnavailable: "Invitation unavailable",
      invitationUnavailableDescription: "This invitation is no longer valid",
    },
    roles: { member: "Member" },
  }),
  useSession: () => ({
    data: sessionPending ? undefined : { user: { id: "u1", name: "Ada", email: "ada@example.com" } },
    isPending: sessionPending,
  }),
  useAuthenticate: () => ({
    data: sessionPending ? undefined : { user: { name: "Ada", email: "ada@example.com" } },
    isPending: sessionPending,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useInvitation: () => ({ data: invitation, isPending: invitationPending }),
  useAcceptInvitation: () => ({ mutate: mockAccept, isPending: false }),
  useRejectInvitation: () => ({ mutate: mockReject, isPending: false }),
}));

const { AcceptInvitation } = await import("./accept-invitation");

function setInvitationId(id: string | null) {
  window.history.replaceState({}, "", id ? `/?invitationId=${id}` : "/");
}

afterEach(() => {
  document.body.innerHTML = "";
  sessionPending = false;
  invitation = undefined;
  invitationPending = false;
  mockNavigate.mockReset();
  mockAccept.mockReset();
  mockReject.mockReset();
  setInvitationId(null);
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AcceptInvitation));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("AcceptInvitation", () => {
  it("session 加载中：渲染骨架", () => {
    sessionPending = true;
    setInvitationId("inv-1");
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(container.querySelector("button")).toBeNull();

    unmount();
  });

  it("有效邀请：渲染组织名/角色，接受 → acceptInvitation", () => {
    setInvitationId("inv-1");
    invitation = {
      id: "inv-1",
      status: "pending",
      role: "member",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      organizationName: "Acme",
    };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Acme");
    expect(container.textContent).toContain("Join Acme as Member");
    expect(container.textContent).toContain("ada@example.com");

    const accept = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Accept"),
    );
    act(() => accept?.click());
    expect(mockAccept).toHaveBeenCalledWith({ invitationId: "inv-1" });

    unmount();
  });

  it("有效邀请：拒绝 → rejectInvitation", () => {
    setInvitationId("inv-1");
    invitation = {
      id: "inv-1",
      status: "pending",
      role: "member",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      organizationName: "Acme",
    };
    const { container, unmount } = render();

    const reject = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Reject"),
    );
    act(() => reject?.click());
    expect(mockReject).toHaveBeenCalledWith({ invitationId: "inv-1" });

    unmount();
  });

  it("过期邀请：渲染不可用提示与返回按钮", () => {
    setInvitationId("inv-1");
    invitation = {
      id: "inv-1",
      status: "pending",
      role: "member",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      organizationName: "Acme",
    };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Invitation unavailable");
    expect(container.textContent).toContain("This invitation is no longer valid");

    const back = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Return"),
    );
    act(() => back?.click());
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/dashboard",
      replace: true,
    });

    unmount();
  });

  it("已处理邀请（非 pending）：同样渲染不可用状态", () => {
    setInvitationId("inv-1");
    invitation = {
      id: "inv-1",
      status: "accepted",
      role: "member",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Invitation unavailable");
    unmount();
  });

  it("无 invitationId 参数：不查询邀请，渲染不可用状态", () => {
    setInvitationId(null);
    invitation = undefined;
    invitationPending = true;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Invitation unavailable");
    unmount();
  });
});
