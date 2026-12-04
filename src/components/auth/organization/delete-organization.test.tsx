/// <reference lib="dom" />

/**
 * DeleteOrganization 测试。
 *
 * - 权限查询中：渲染骨架
 * - 无 organization:delete 权限：不渲染
 * - 有权限：渲染删除行，点击打开确认对话框
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let permission: { success: boolean } | undefined;
let permissionPending = false;
let activeOrganization: { id: string; name: string } | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    localization: {
      deleteOrganization: "Delete organization",
      deleteOrganizationDescription: "Permanently removes the organization",
    },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: false }),
  useHasPermission: () => ({ data: permission, isPending: permissionPending }),
}));

mock.module("./delete-organization-dialog", () => ({
  DeleteOrganizationDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "delete-dialog", "data-open": String(open) }),
}));

const { DeleteOrganization } = await import("./delete-organization");

afterEach(() => {
  permission = undefined;
  permissionPending = false;
  activeOrganization = undefined;
  document.body.innerHTML = "";
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(DeleteOrganization));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("DeleteOrganization", () => {
  it("权限查询中：渲染骨架", () => {
    permissionPending = true;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
    expect(container.querySelector("button")).toBeNull();

    unmount();
  });

  it("无删除权限：不渲染", () => {
    permission = { success: false };
    const { container, unmount } = render();

    expect(container.textContent).toBe("");
    expect(container.querySelector("button")).toBeNull();

    unmount();
  });

  it("有删除权限：点击打开确认对话框", () => {
    permission = { success: true };
    activeOrganization = { id: "org-1", name: "Acme" };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Delete organization");

    const button = container.querySelector<HTMLButtonElement>("button");
    act(() => button?.click());
    expect(container.querySelector('[data-testid="delete-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  it("无激活组织：按钮禁用", () => {
    permission = { success: true };
    const { container, unmount } = render();

    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="delete-dialog"]')).toBeNull();

    unmount();
  });
});
