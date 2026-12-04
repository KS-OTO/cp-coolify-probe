/// <reference lib="dom" />

/**
 * Organization（管理壳）测试。
 *
 * - 未提供 view/path：抛错
 * - 未知 path：抛错并列出合法路径
 * - path=people：渲染 People 内容；点击设置页签导航
 * - teams 开启时才渲染团队页签与内容
 * - roles 开启但无 ac:read 权限：回退到设置页内容
 * - 无激活组织且加载完成：重定向到组织列表
 * - 插件 organizationTabs 渲染扩展页签
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});

let activeOrganization: { id: string; name: string; slug: string } | null = {
  id: "org-1",
  name: "Acme",
  slug: "acme",
};
let activePending = false;
let teamsEnabled = false;
let rolesEnabled = false;
let canReadRoles = false;
let plugins: unknown[] = [];

const ExtensionTab = () => React.createElement("div", { "data-testid": "extension-content" });

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    basePaths: { organization: "/organization", settings: "/settings" },
    localization: { settings: { settings: "Settings", account: "account" } },
    navigate: mockNavigate,
    plugins,
    viewPaths: { settings: { account: "account" } },
  }),
  useAuthenticate: () => ({ data: { user: { id: "u1" } }, isPending: false }),
  useAuthPlugin: () => ({
    dynamicAccessControl: rolesEnabled ? { enabled: true } : undefined,
    localization: { teams: "Teams", people: "People", roles: "Roles" },
    slug: undefined,
    slugPrefix: "",
    teams: teamsEnabled,
    viewPaths: {
      organization: {
        settings: "settings",
        people: "people",
        teams: "teams",
        roles: "roles",
      },
      settings: { organizations: "organizations" },
    },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: activePending }),
  useHasPermission: () => ({ data: { success: canReadRoles }, isPending: false }),
}));

mock.module("./organization-people", () => ({
  OrganizationPeople: () => React.createElement("div", { "data-testid": "people" }),
}));

mock.module("./organization-settings", () => ({
  OrganizationSettings: () => React.createElement("div", { "data-testid": "settings-content" }),
}));

mock.module("./organization-teams", () => ({
  OrganizationTeams: () => React.createElement("div", { "data-testid": "teams-content" }),
}));

mock.module("./organization-roles", () => ({
  OrganizationRoles: () => React.createElement("div", { "data-testid": "roles-content" }),
}));

const { Organization } = await import("./organization");

afterEach(() => {
  document.body.innerHTML = "";
  mockNavigate.mockReset();
  activeOrganization = { id: "org-1", name: "Acme", slug: "acme" };
  activePending = false;
  teamsEnabled = false;
  rolesEnabled = false;
  canReadRoles = false;
  plugins = [];
});

function render(props: Partial<React.ComponentProps<typeof Organization>>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(Organization, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("Organization", () => {
  it("未提供 view/path：抛错", () => {
    expect(() => render({})).toThrow(/view`? or `?path/);
  });

  it("未知 path：抛错并列出合法路径", () => {
    expect(() => render({ path: "unknown" })).toThrow(/Unknown organization path "unknown"/);
  });

  it("path=people：渲染 People 内容", () => {
    const { container, unmount } = render({ path: "people" });

    expect(container.querySelector('[data-testid="people"]')).not.toBeNull();
    expect(container.textContent).toContain("People");

    unmount();
  });

  it("点击设置页签导航到 organization settings", () => {
    const { container, unmount } = render({ path: "people" });

    const settingsTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Settings"),
    );
    act(() => settingsTab?.click());

    expect(mockNavigate).toHaveBeenCalledWith({ to: "/organization/settings" });

    unmount();
  });

  it("teams 开启：渲染团队页签与内容；关闭：不渲染", () => {
    teamsEnabled = true;
    const withTeams = render({ path: "people" });
    expect(withTeams.container.textContent).toContain("Teams");
    withTeams.unmount();

    teamsEnabled = false;
    const withoutTeams = render({ path: "people" });
    expect(withoutTeams.container.textContent).not.toContain("Teams");
    withoutTeams.unmount();
  });

  it("teams 开启：teams 视图渲染团队内容", () => {
    teamsEnabled = true;
    const { container, unmount } = render({ path: "teams" });

    expect(container.querySelector('[data-testid="teams-content"]')).not.toBeNull();

    unmount();
  });

  it("teams 关闭：teams 视图视为未知路径（不渲染空白页）", () => {
    teamsEnabled = false;
    expect(() => render({ path: "teams" })).toThrow(/Unknown organization path "teams"/);
  });

  it("roles 开启但无权限：不渲染角色页签，roles 视图回退到设置内容", () => {
    rolesEnabled = true;
    canReadRoles = false;
    const { container, unmount } = render({ path: "roles" });

    const rolesTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Roles"),
    );
    expect(rolesTab?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="settings-content"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="roles-content"]')).toBeNull();

    unmount();
  });

  it("roles 开启且有权限：渲染角色页签与内容", () => {
    rolesEnabled = true;
    canReadRoles = true;
    const { container, unmount } = render({ path: "roles" });

    expect(container.textContent).toContain("Roles");
    expect(container.querySelector('[data-testid="roles-content"]')).not.toBeNull();

    unmount();
  });

  it("无激活组织且加载完成：重定向到组织列表", () => {
    activeOrganization = null;
    const { container, unmount } = render({ path: "people" });

    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/settings/organizations",
      replace: true,
    });
    expect(container.childElementCount).toBe(0);

    unmount();
  });

  it("插件 organizationTabs：渲染扩展页签与内容", () => {
    plugins = [
      {
        id: "billing",
        organizationTabs: [{ id: "billing", path: "billing", label: "Billing", component: ExtensionTab }],
      },
    ];
    const { container, unmount } = render({ path: "people" });

    expect(container.textContent).toContain("Billing");

    unmount();
  });
});
