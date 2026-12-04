/// <reference lib="dom" />

/**
 * UserInvitationsEmpty 测试：验证邮箱前后两种空态文案。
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
      noInvitations: "No invitations",
      userInvitationsEmptyDescription: "Invitations to join organizations appear here",
      verifyEmailToViewInvitations: "Verify your email",
      verifyEmailToViewInvitationsDescription: "Confirm your address to see invitations",
    },
  }),
}));

const { UserInvitationsEmpty } = await import("./user-invitations-empty");

afterEach(() => {
  document.body.innerHTML = "";
});

function render(props: { verificationRequired?: boolean } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserInvitationsEmpty, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("UserInvitationsEmpty", () => {
  it("默认：无邀请文案", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("No invitations");
    expect(container.textContent).toContain("Invitations to join organizations appear here");
    expect(container.textContent).not.toContain("Verify your email");

    unmount();
  });

  it("verificationRequired：提示先验证邮箱", () => {
    const { container, unmount } = render({ verificationRequired: true });

    expect(container.textContent).toContain("Verify your email");
    expect(container.textContent).toContain("Confirm your address to see invitations");
    expect(container.textContent).not.toContain("No invitations");

    unmount();
  });
});
