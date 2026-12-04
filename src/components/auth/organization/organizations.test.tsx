/// <reference lib="dom" />

/**
 * Organizations 测试。
 *
 * - 列表加载中：渲染骨架行
 * - 空列表：渲染 OrganizationsEmpty
 * - 有组织：渲染每个组织行
 * - allowOrganizationCreation=false：不渲染头部创建按钮
 * - organizationLimit 触顶：头部创建按钮禁用
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let organizations: { id: string; name: string }[] | undefined;
let organizationsPending = false;
let allowOrganizationCreation = true;
let organizationLimit: number | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    allowOrganizationCreation,
    localization: {
      organizations: "Organizations",
      createOrganization: "Create organization",
      noOrganizations: "No organizations",
      organizationsDescription: "Organizations you belong to",
    },
    organizationLimit,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useListOrganizations: () => ({ data: organizations, isPending: organizationsPending }),
}));

mock.module("./organization-row", () => ({
  OrganizationRow: ({ organization }: { organization: { name: string } }) =>
    React.createElement("div", { "data-testid": "org-row" }, organization.name),
}));

mock.module("./create-organization-dialog", () => ({
  CreateOrganizationDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "create-dialog", "data-open": String(open) }),
}));

const { Organizations } = await import("./organizations");

afterEach(() => {
  document.body.innerHTML = "";
  organizations = undefined;
  organizationsPending = false;
  allowOrganizationCreation = true;
  organizationLimit = undefined;
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(Organizations));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function headerCreateButton(container: HTMLElement) {
  return Array.from(container.querySelectorAll("button")).at(0);
}

describe("Organizations", () => {
  it("加载中：渲染骨架行", () => {
    organizationsPending = true;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-testid="org-row"]')).toBeNull();

    unmount();
  });

  it("空列表：渲染空态与创建入口", () => {
    organizations = [];
    const { container, unmount } = render();

    expect(container.textContent).toContain("No organizations");
    // 头部按钮 + 空态按钮
    expect(
      Array.from(container.querySelectorAll("button")).filter((button) =>
        button.textContent?.includes("Create organization"),
      ).length,
    ).toBe(2);

    unmount();
  });

  it("有组织：逐个渲染组织行", () => {
    organizations = [
      { id: "o1", name: "Acme" },
      { id: "o2", name: "Globex" },
    ];
    const { container, unmount } = render();

    const rows = Array.from(container.querySelectorAll('[data-testid="org-row"]')).map((row) => row.textContent);
    expect(rows).toEqual(["Acme", "Globex"]);
    // 行间分隔符
    expect(container.querySelectorAll('[data-slot="item-separator"]').length).toBe(1);

    unmount();
  });

  it("allowOrganizationCreation=false：无头部创建按钮与对话框", () => {
    organizations = [];
    allowOrganizationCreation = false;
    const { container, unmount } = render();

    // 仅剩空态按钮，且因不可创建而禁用
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="create-dialog"]')).toBeNull();

    unmount();
  });

  it("organizationLimit 触顶：创建按钮禁用且不挂载对话框", () => {
    organizations = [
      { id: "o1", name: "Acme" },
      { id: "o2", name: "Globex" },
    ];
    organizationLimit = 2;
    const { container, unmount } = render();

    expect(headerCreateButton(container)?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="create-dialog"]')).toBeNull();

    unmount();
  });

  it("未触顶：头部创建按钮打开对话框", () => {
    organizations = [{ id: "o1", name: "Acme" }];
    organizationLimit = 3;
    const { container, unmount } = render();

    const button = headerCreateButton(container);
    expect(button?.disabled).toBe(false);
    expect(container.querySelector('[data-testid="create-dialog"]')?.getAttribute("data-open")).toBe("false");

    act(() => button?.click());
    expect(container.querySelector('[data-testid="create-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });
});
