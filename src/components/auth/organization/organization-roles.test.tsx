/// <reference lib="dom" />

/**
 * OrganizationRoles 测试。
 *
 * - 权限查询中：渲染 spinner
 * - 无 ac:read 权限：不渲染内容
 * - 有角色：渲染角色名与权限数量
 * - 无角色：渲染空态说明
 * - 有创建权限：点击 Create role 打开角色对话框（含权限复选框）
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let canReadPending = false;
let canRead = true;
let canCreate = true;
let rolesLoading = false;
let roles: { id: string; role: string; permission: Record<string, string[]> }[] | undefined = [];

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { fieldRequired: "Required" },
      settings: { cancel: "Cancel", saveChanges: "Save changes", optional: "optional" },
    },
  }),
  useAuthPlugin: () => ({
    dynamicAccessControl: {
      enabled: true,
      permissions: {
        project: { label: "Project", actions: { read: "Read", write: "Write" } },
      },
    },
    localization: {
      roles: "Roles",
      rolesDescription: "Custom access-control roles",
      createRole: "Create role",
      editRole: "Edit role",
      search: "Search",
      permissions: "Permissions",
      all: "All",
      clear: "Clear",
      roleName: "Role name",
      roleNamePlaceholder: "Role name",
      actions: "Actions",
      deleteRole: "Delete role",
      deleteRoleDescription: "This deletes the role",
      roleInUse: "{{count}} members use this role",
      noRoles: "No roles yet",
      noRolesDescription: "Create your first role",
      rolesDeleted: "{{count}} roles deleted",
      deleteSelectedRoles: "Delete selected roles",
      deleteSelectedRolesDescription: "This deletes the selected roles",
      selectedCount: "{{count}} selected",
      permissionsLimitedDescription: "You cannot grant permissions you do not have",
      roleCreated: "Role created",
      roleUpdated: "Role updated",
      roleDeleted: "Role deleted",
      paginationRange: "{{from}}–{{to}} of {{total}}",
      pageOf: "Page {{page}} of {{pages}}",
      rowsPerPage: "Rows per page",
      firstPage: "First page",
      previousPage: "Previous page",
      nextPage: "Next page",
      lastPage: "Last page",
    },
    modelFields: { role: [] },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useHasPermission: (_client: unknown, options: { permissions: Record<string, string[]> }) => {
    const action = options.permissions.ac?.[0];
    if (action === "read") return { data: { success: canRead }, isPending: canReadPending };
    if (action === "create") return { data: { success: canCreate }, isPending: false };
    return { data: { success: false }, isPending: false };
  },
  useListRoles: () => ({ data: roles, isLoading: rolesLoading, isPending: rolesLoading }),
  useListOrganizationMembers: () => ({ data: { members: [], total: 0 }, isPending: false }),
  useCreateRole: () => ({ mutateAsync: mock(async () => ({})), isPending: false }),
  useUpdateRole: () => ({ mutateAsync: mock(async () => ({})), isPending: false }),
  useDeleteRole: () => ({ mutate: mock(() => {}), mutateAsync: mock(async () => ({})), isPending: false }),
}));

const { OrganizationRoles } = await import("./organization-roles");

afterEach(() => {
  document.body.innerHTML = "";
  canReadPending = false;
  canRead = true;
  canCreate = true;
  rolesLoading = false;
  roles = [];
  window.history.replaceState({}, "", "/");
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationRoles, { organizationId: "org-1" }));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationRoles", () => {
  it("权限查询中：渲染 spinner", () => {
    canReadPending = true;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Roles");
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    unmount();
  });

  it("无 ac:read 权限：不渲染列表", () => {
    canRead = false;
    const { container, unmount } = render();

    expect(container.querySelector("table")).toBeNull();

    unmount();
  });

  it("有角色：渲染角色名与权限数量", () => {
    roles = [
      { id: "r1", role: "editor", permission: { project: ["read", "write"] } },
      { id: "r2", role: "viewer", permission: { project: ["read"] } },
    ];
    const { container, unmount } = render();

    expect(container.textContent).toContain("editor");
    expect(container.textContent).toContain("viewer");
    expect(container.textContent).toContain("2");
    expect(container.textContent).toContain("1");

    unmount();
  });

  it("无角色：渲染空态说明", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("No roles yet");
    expect(container.textContent).toContain("Create your first role");

    unmount();
  });

  it("有创建权限：打开角色对话框并渲染权限复选框", () => {
    const { container, unmount } = render();

    const create = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Create role"),
    );
    expect(create).not.toBeUndefined();
    act(() => create?.click());

    expect(document.querySelector('input[name="name"]')).not.toBeNull();
    // 权限注册表渲染为复选框（Read / Write）
    expect(document.body.textContent).toContain("Project");
    expect(document.body.textContent).toContain("Read");
    expect(document.body.textContent).toContain("Write");

    unmount();
  });

  it("无创建权限：不渲染创建入口", () => {
    canCreate = false;
    const { container, unmount } = render();

    expect(
      Array.from(container.querySelectorAll("button")).some((button) => button.textContent?.includes("Create role")),
    ).toBe(false);

    unmount();
  });
});
