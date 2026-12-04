/// <reference lib="dom" />

/**
 * LeaveOrganization 测试。
 *
 * - 无激活组织：按钮禁用，不渲染确认对话框
 * - 有激活组织：按钮可用，点击打开确认对话框
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let activeOrganization: { id: string; name: string } | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    localization: {
      leaveOrganization: "Leave organization",
      leaveOrganizationDescription: "You will lose access",
    },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: false }),
}));

mock.module("./leave-organization-dialog", () => ({
  LeaveOrganizationDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "leave-dialog", "data-open": String(open) }),
}));

const { LeaveOrganization } = await import("./leave-organization");

afterEach(() => {
  activeOrganization = undefined;
  document.body.innerHTML = "";
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(LeaveOrganization));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("LeaveOrganization", () => {
  it("无激活组织：按钮禁用且无对话框", () => {
    const { container, unmount } = render();

    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="leave-dialog"]')).toBeNull();

    unmount();
  });

  it("有激活组织：点击打开确认对话框", () => {
    activeOrganization = { id: "org-1", name: "Acme" };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Leave organization");
    expect(container.textContent).toContain("You will lose access");

    const button = container.querySelector<HTMLButtonElement>("button");
    expect(button?.disabled).toBe(false);
    expect(container.querySelector('[data-testid="leave-dialog"]')?.getAttribute("data-open")).toBe("false");

    act(() => button?.click());
    expect(container.querySelector('[data-testid="leave-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });
});
