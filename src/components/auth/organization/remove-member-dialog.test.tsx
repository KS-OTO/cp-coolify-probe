/// <reference lib="dom" />

/**
 * RemoveMemberDialog 测试。
 *
 * - 渲染警告文案、成员信息与角色徽标
 * - 确认 → removeMember({ memberIdOrEmail, organizationId })；成功后关闭
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockRemoveMember = mock((_vars: unknown) => {});
let removeOptions: { onSuccess?: () => void } = {};

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: { settings: { cancel: "Cancel" } },
  }),
  useSession: () => ({ data: null, isPending: false }),
  useAuthPlugin: () => ({
    localization: {
      removeMember: "Remove member",
      removeMemberWarning: "They will lose access immediately",
      memberRemoved: "Member removed",
    },
    roles: { member: "Member" },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useRemoveMember: (_client: unknown, options?: { onSuccess?: () => void }) => {
    removeOptions = options ?? {};
    return { mutate: mockRemoveMember, isPending: false };
  },
}));

const { RemoveMemberDialog } = await import("./remove-member-dialog");

const member = {
  id: "m2",
  organizationId: "org-1",
  userId: "u2",
  role: "member",
  user: { id: "u2", name: "Grace Hopper", email: "grace@example.com" },
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  mockRemoveMember.mockReset();
  removeOptions = {};
});

function render() {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(RemoveMemberDialog, { member, onOpenChange, open: true }));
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

describe("RemoveMemberDialog", () => {
  it("渲染警告、成员信息与角色徽标", () => {
    const { unmount } = render();

    expect(document.body.textContent).toContain("Remove member");
    expect(document.body.textContent).toContain("They will lose access immediately");
    expect(document.body.textContent).toContain("Grace Hopper");
    expect(document.body.textContent).toContain("Member");
    expect(document.body.textContent).toContain("Cancel");

    unmount();
  });

  it("确认 → removeMember({ memberIdOrEmail, organizationId })，成功后关闭", () => {
    const { onOpenChange, unmount } = render();

    const confirm = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Remove member",
    );
    if (!confirm) throw new Error("confirm button missing");

    act(() => confirm.click());
    expect(mockRemoveMember).toHaveBeenCalledWith({
      memberIdOrEmail: "m2",
      organizationId: "org-1",
    });

    act(() => removeOptions.onSuccess?.());
    expect(onOpenChange).toHaveBeenCalledWith(false);

    unmount();
  });
});
