/// <reference lib="dom" />

/**
 * OrganizationInvitationsEmpty 测试。
 *
 * - 无邀请入口回调：只有空态文案
 * - 有 onInvitePress：渲染邀请按钮并回调
 * - isInvitePending：按钮禁用
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuthPlugin: () => ({
    localization: {
      noInvitations: "No pending invitations",
      organizationInvitationsEmptyDescription: "Invite teammates to collaborate",
      inviteMember: "Invite member",
    },
  }),
}));

const { OrganizationInvitationsEmpty } = await import("./organization-invitations-empty");

afterEach(() => {
  document.body.innerHTML = "";
});

function render(props: { isInvitePending?: boolean; onInvitePress?: () => void } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationInvitationsEmpty, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationInvitationsEmpty", () => {
  it("无邀请入口：只渲染文案", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("No pending invitations");
    expect(container.textContent).toContain("Invite teammates to collaborate");
    expect(container.querySelector("button")).toBeNull();

    unmount();
  });

  it("有 onInvitePress：渲染按钮并回调", () => {
    const onInvitePress = mock(() => {});
    const { container, unmount } = render({ onInvitePress });

    const button = container.querySelector("button");
    act(() => button?.click());
    expect(onInvitePress).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("isInvitePending：按钮禁用", () => {
    const { container, unmount } = render({ isInvitePending: true, onInvitePress: () => {} });
    expect(container.querySelector("button")?.disabled).toBe(true);
    unmount();
  });
});
