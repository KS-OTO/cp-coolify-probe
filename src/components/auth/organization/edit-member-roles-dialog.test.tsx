/// <reference lib="dom" />

/**
 * EditMemberRolesDialog 测试。
 *
 * - 单选模式（allowMultipleRoles=false）：当前角色被选中，切换后提交 [{ role }]
 * - 多选模式：勾选追加角色；仅剩一个已选角色时不可取消
 * - protectedRoleRemovalDisabled：受保护角色不可取消
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockUpdateMemberRole = mock(async (_vars: unknown) => ({}));

let allowMultipleRoles = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: { settings: { cancel: "Cancel", saveChanges: "Save changes" } },
  }),
  useAuthPlugin: () => ({
    allowMultipleRoles,
    localization: {
      changeMemberRole: "Change member role",
      changeMemberRoleDescription: "Pick one or more roles",
      selectAtLeastOneRole: "Select at least one role",
      memberRoleUpdated: "Role updated",
    },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useUpdateMemberRole: (_client: unknown, options?: { onSuccess?: () => void }) => ({
    mutateAsync: async (vars: unknown) => {
      const result = await mockUpdateMemberRole(vars);
      options?.onSuccess?.();
      return result;
    },
    isPending: false,
  }),
}));

const { EditMemberRolesDialog } = await import("./edit-member-roles-dialog");

afterEach(() => {
  document.body.innerHTML = "";
  allowMultipleRoles = false;
  mockUpdateMemberRole.mockClear();
});

const roles: Array<[string, string]> = [
  ["member", "Member"],
  ["admin", "Admin"],
];

function render(props: Partial<React.ComponentProps<typeof EditMemberRolesDialog>> = {}) {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(EditMemberRolesDialog, {
        member: { id: "m1", role: "member" },
        onOpenChange,
        open: true,
        organizationId: "org-1",
        roles,
        ...props,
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

function radios() {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
}

function checkboxes() {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('[role="checkbox"]'));
}

function submit() {
  const form = document.querySelector("form");
  if (!form) throw new Error("form missing");
  return form;
}

describe("EditMemberRolesDialog", () => {
  it("单选模式：当前角色选中，切换后提交新角色", async () => {
    const { onOpenChange, unmount } = render();

    const options = radios();
    // 标签在父级 label 中，选项以 id 标识角色
    expect(options.map((option) => option.id)).toEqual(["member-m1-role-member", "member-m1-role-admin"]);
    expect(options[0]?.getAttribute("aria-checked")).toBe("true");
    expect(options[1]?.getAttribute("aria-checked")).toBe("false");

    act(() => options[1]?.click());
    expect(radios()[1]?.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      submit().requestSubmit();
      await Promise.resolve();
    });

    expect(mockUpdateMemberRole).toHaveBeenCalledWith({
      memberId: "m1",
      organizationId: "org-1",
      role: ["admin"],
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    unmount();
  });

  it("多选模式：勾选追加角色后提交多个角色", async () => {
    allowMultipleRoles = true;
    const { unmount } = render();

    const options = checkboxes();
    expect(options[0]?.getAttribute("aria-checked")).toBe("true");
    expect(options[1]?.getAttribute("aria-checked")).toBe("false");

    act(() => options[1]?.click());

    await act(async () => {
      submit().requestSubmit();
      await Promise.resolve();
    });

    expect(mockUpdateMemberRole).toHaveBeenCalledWith({
      memberId: "m1",
      organizationId: "org-1",
      role: ["member", "admin"],
    });

    unmount();
  });

  it("多选模式：仅剩一个角色时不可取消", () => {
    allowMultipleRoles = true;
    const { unmount } = render();

    expect(checkboxes()[0]?.disabled).toBe(true);
    expect(checkboxes()[1]?.disabled).toBe(false);

    unmount();
  });

  it("protectedRoleRemovalDisabled：受保护角色选项禁用", () => {
    const { unmount } = render({
      member: { id: "m1", role: "owner" },
      protectedRole: "owner",
      protectedRoleRemovalDisabled: true,
      roles: [
        ["owner", "Owner"],
        ["admin", "Admin"],
      ],
    });

    const options = radios();
    expect(options[0]?.getAttribute("aria-checked")).toBe("true");
    expect(options[0]?.disabled).toBe(true);
    expect(options[1]?.disabled).toBe(true);

    unmount();
  });
});
