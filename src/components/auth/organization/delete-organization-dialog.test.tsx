/// <reference lib="dom" />

/**
 * DeleteOrganizationDialog 测试。
 *
 * - 渲染组织信息与确认文案
 * - 提交 → deleteOrganization({ organizationId })；成功后关闭并跳转组织列表
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockDeleteOrganization = mock(async (_vars: unknown) => ({}));

type DeleteOptions = { onSuccess?: () => void };
let deleteOptions: DeleteOptions = {};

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
      deleteOrganization: "Delete organization",
      deleteOrganizationDescription: "This cannot be undone",
      organizationDeleted: "Organization deleted",
    },
    viewPaths: { settings: { organizations: "organizations" } },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useDeleteOrganization: (_client: unknown, options?: DeleteOptions) => {
    deleteOptions = options ?? {};
    return { mutateAsync: mockDeleteOrganization, isPending: false };
  },
}));

// 组织信息行由 OrganizationView 独立覆盖，这里 stub 掉以聚焦提交契约。
mock.module("./organization-view", () => ({
  OrganizationView: ({ organization }: { organization: { name: string } }) =>
    React.createElement("span", { "data-testid": "org-view" }, organization.name),
}));

const { DeleteOrganizationDialog } = await import("./delete-organization-dialog");

const organization = {
  id: "org-1",
  name: "Acme",
  slug: "acme",
  createdAt: new Date(),
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  mockNavigate.mockReset();
  mockDeleteOrganization.mockClear();
  deleteOptions = {};
});

function render() {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(DeleteOrganizationDialog, {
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

describe("DeleteOrganizationDialog", () => {
  it("渲染组织名与确认文案", () => {
    const { unmount } = render();

    // 对话框内容经 portal 渲染
    expect(document.body.textContent).toContain("Delete organization");
    expect(document.body.textContent).toContain("This cannot be undone");
    expect(document.body.textContent).toContain("Acme");
    expect(document.body.textContent).toContain("Cancel");

    unmount();
  });

  it("提交 → deleteOrganization 并跳转组织列表", async () => {
    const { onOpenChange, unmount } = render();

    expect(deleteOptions.onSuccess).toBeDefined();

    const form = document.querySelector("form");
    if (!form) throw new Error("form missing");

    await act(async () => {
      form.requestSubmit();
      await Promise.resolve();
    });

    expect(mockDeleteOrganization).toHaveBeenCalledWith({ organizationId: "org-1" });

    // 模拟 react-query 成功后回调
    await act(async () => {
      deleteOptions.onSuccess?.();
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/settings/organizations",
      replace: true,
    });

    unmount();
  });
});
