/// <reference lib="dom" />

/**
 * OrganizationDangerZone 测试。
 *
 * - 权限查询中：渲染删除行骨架，不渲染任何操作
 * - 无 organization:delete 权限：渲染离开组织行，不渲染删除行
 * - 有权限：离开 + 分隔符 + 删除行
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let permission: { success: boolean } | undefined;
let permissionPending = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: { settings: { dangerZone: "Danger zone" } },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useHasPermission: () => ({ data: permission, isPending: permissionPending }),
}));

mock.module("./leave-organization", () => ({
  LeaveOrganization: () => React.createElement("div", { "data-testid": "leave" }),
}));

mock.module("./delete-organization", () => ({
  DeleteOrganization: () => React.createElement("div", { "data-testid": "delete" }),
}));

const { OrganizationDangerZone } = await import("./organization-danger-zone");

afterEach(() => {
  document.body.innerHTML = "";
  permission = undefined;
  permissionPending = false;
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationDangerZone));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationDangerZone", () => {
  it("权限查询中：渲染骨架，不渲染操作行", () => {
    permissionPending = true;
    const { container, unmount } = render();

    expect(container.textContent).toContain("Danger zone");
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
    expect(container.querySelector('[data-testid="leave"]')).toBeNull();
    expect(container.querySelector('[data-testid="delete"]')).toBeNull();

    unmount();
  });

  it("无删除权限：只渲染离开组织", () => {
    permission = { success: false };
    const { container, unmount } = render();

    expect(container.querySelector('[data-testid="leave"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="delete"]')).toBeNull();
    expect(container.querySelector('[data-slot="separator"]')).toBeNull();

    unmount();
  });

  it("有删除权限：渲染离开组织 + 分隔符 + 删除组织", () => {
    permission = { success: true };
    const { container, unmount } = render();

    expect(container.querySelector('[data-testid="leave"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="delete"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-slot="separator"]').length).toBe(1);

    unmount();
  });
});
