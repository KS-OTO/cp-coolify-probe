/// <reference lib="dom" />

/**
 * LeaveOrganizationDialog 测试。
 *
 * - 渲染组织信息与警告文案
 * - 点击确认 → leaveOrganization({ organizationId })；成功后关闭、提示并跳转组织列表
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockLeaveOrganization = mock((_vars: unknown) => {});

type LeaveOptions = { onSuccess?: () => void };
let leaveOptions: LeaveOptions = {};

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    basePaths: { settings: "/settings" },
    localization: { settings: { cancel: "Cancel" } },
    navigate: mockNavigate,
  }),
  useAuthPlugin: () => ({
    localization: {
      leaveOrganization: "Leave organization",
      leaveOrganizationDescription: "You will lose access",
      leftOrganization: "You left the organization",
    },
    viewPaths: { settings: { organizations: "organizations" } },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useLeaveOrganization: (_client: unknown, options?: LeaveOptions) => {
    leaveOptions = options ?? {};
    return { mutate: mockLeaveOrganization, isPending: false };
  },
}));

mock.module("./organization-view", () => ({
  OrganizationView: ({ organization }: { organization: { name: string } }) =>
    React.createElement("span", { "data-testid": "org-view" }, organization.name),
}));

const { LeaveOrganizationDialog } = await import("./leave-organization-dialog");

const organization = {
  id: "org-1",
  name: "Acme",
  slug: "acme",
  createdAt: new Date(),
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  mockNavigate.mockReset();
  mockLeaveOrganization.mockReset();
  leaveOptions = {};
});

function render() {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(LeaveOrganizationDialog, {
        onOpenChange,
        open: true,
        organization,
      }),
    );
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

describe("LeaveOrganizationDialog", () => {
  it("渲染组织信息与警告文案", () => {
    const { unmount } = render();

    expect(document.body.textContent).toContain("Leave organization");
    expect(document.body.textContent).toContain("You will lose access");
    expect(document.body.textContent).toContain("Acme");
    expect(document.body.textContent).toContain("Cancel");

    unmount();
  });

  it("确认 → leaveOrganization 并跳转组织列表", () => {
    const { onOpenChange, unmount } = render();

    const confirm = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Leave organization",
    );
    if (!confirm) throw new Error("confirm button missing");

    act(() => confirm.click());
    expect(mockLeaveOrganization).toHaveBeenCalledWith({ organizationId: "org-1" });

    act(() => leaveOptions.onSuccess?.());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/settings/organizations",
      replace: true,
    });

    unmount();
  });
});
