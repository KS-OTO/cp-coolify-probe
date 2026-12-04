/// <reference lib="dom" />

/**
 * OrganizationProfile 测试。
 *
 * - 渲染标题/名称/slug 输入（来自激活组织）
 * - 无激活组织：占位骨架
 * - 有 update 权限：保存按钮可用，提交 → updateOrganization({ data })
 * - 无 update 权限：不渲染保存按钮
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockUpdateOrganization = mock(async (_vars: unknown) => ({}));

let activeOrganization: { id: string; name: string; slug: string } | undefined;
let canUpdate: { success: boolean } | undefined = { success: true };
let canUpdatePending = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { fieldRequired: "Required" },
      settings: { cancel: "Cancel", optional: "optional", saveChanges: "Save changes" },
    },
  }),
  useAuthPlugin: () => ({
    additionalFields: [],
    localization: {
      organizationProfile: "Organization profile",
      name: "Name",
      namePlaceholder: "Acme Inc.",
      slug: "Slug",
      slugPlaceholder: "acme",
      organizationUpdatedSuccess: "Saved",
    },
    hideSlug: false,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: false }),
  useHasPermission: () => ({ data: canUpdate, isPending: canUpdatePending }),
  useUpdateOrganization: () => ({ mutateAsync: mockUpdateOrganization, isPending: false }),
  useCheckSlug: () => ({
    mutate: () => {},
    data: undefined,
    error: null,
    reset: () => {},
  }),
}));

mock.module("./change-organization-logo", () => ({
  ChangeOrganizationLogo: () => React.createElement("div", { "data-testid": "logo" }),
}));

const { OrganizationProfile } = await import("./organization-profile");

afterEach(() => {
  document.body.innerHTML = "";
  activeOrganization = undefined;
  canUpdate = { success: true };
  canUpdatePending = false;
  mockUpdateOrganization.mockClear();
});

function render(props: React.ComponentProps<typeof OrganizationProfile> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationProfile, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationProfile", () => {
  it("渲染标题、名称与 slug 输入（取自激活组织）", () => {
    activeOrganization = { id: "org-1", name: "Acme", slug: "acme" };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Organization profile");
    expect(container.querySelector<HTMLInputElement>('input[name="name"]')?.value).toBe("Acme");
    expect(container.querySelector<HTMLInputElement>('input[name="slug"]')?.value).toBe("acme");
    expect(container.querySelector('[data-testid="logo"]')).not.toBeNull();

    unmount();
  });

  it("无激活组织：名称为骨架占位", () => {
    const { container, unmount } = render();

    expect(container.querySelector('input[name="name"]')).toBeNull();
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    // 保存按钮存在但禁用（无激活组织）
    const submit = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Save changes"),
    );
    expect(submit?.disabled).toBe(true);

    unmount();
  });

  it("hideSlug：不渲染 slug 字段", () => {
    activeOrganization = { id: "org-1", name: "Acme", slug: "acme" };
    const { container, unmount } = render({ hideSlug: true });

    expect(container.querySelector('input[name="name"]')).not.toBeNull();
    expect(container.querySelector('input[name="slug"]')).toBeNull();

    unmount();
  });

  it("有权限：提交保存当前名称与 slug", async () => {
    activeOrganization = { id: "org-1", name: "Acme", slug: "acme" };
    const { container, unmount } = render();

    const form = container.querySelector("form");
    if (!form) throw new Error("form missing");

    await act(async () => {
      form.requestSubmit();
      await Promise.resolve();
    });

    expect(mockUpdateOrganization).toHaveBeenCalledWith({
      data: { name: "Acme", slug: "acme" },
    });

    unmount();
  });

  it("无 update 权限：不渲染保存按钮", () => {
    activeOrganization = { id: "org-1", name: "Acme", slug: "acme" };
    canUpdate = { success: false };
    const { container, unmount } = render();

    expect(container.textContent).not.toContain("Save changes");
    expect(container.querySelector<HTMLInputElement>('input[name="name"]')?.disabled).toBe(true);

    unmount();
  });
});
