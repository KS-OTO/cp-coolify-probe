/// <reference lib="dom" />

/**
 * OrganizationRow 测试。
 *
 * - 渲染组织信息与 Manage 按钮
 * - 未配置 slug：点击 → setActiveOrganization({ organizationId })
 * - 配置 slug：点击 → navigate 到该组织的设置页（带 slugPrefix）
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockSetActiveOrganization = mock(async () => ({ id: "org-1" }));

let slug: string | null | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    basePaths: { organization: "/organization" },
    navigate: mockNavigate,
  }),
  useAuthPlugin: () => ({
    localization: { manage: "Manage" },
    viewPaths: { organization: { settings: "settings" } },
    slug,
    slugPrefix: "acme/",
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useSetActiveOrganization: () => ({
    // 组件用 mutateAsync：先 await 官方 set-active 落库，再导航（A-32）
    mutateAsync: mockSetActiveOrganization,
    isPending: false,
  }),
}));

mock.module("./organization-view", () => ({
  OrganizationView: ({ organization }: { organization: { name: string } }) =>
    React.createElement("span", { "data-testid": "org-view" }, organization.name),
}));

const { OrganizationRow } = await import("./organization-row");

const organization = {
  id: "org-1",
  name: "Acme",
  slug: "acme",
  createdAt: new Date(),
} as never;

afterEach(() => {
  document.body.innerHTML = "";
  mockNavigate.mockReset();
  mockSetActiveOrganization.mockReset();
  slug = undefined;
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationRow, { organization }));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationRow", () => {
  it("渲染组织视图与 Manage 按钮", () => {
    const { container, unmount } = render();

    expect(container.querySelector('[data-testid="org-view"]')?.textContent).toBe("Acme");
    const button = container.querySelector("button");
    expect(button?.textContent).toContain("Manage");
    expect(button?.getAttribute("aria-label")).toBe("Manage");

    unmount();
  });

  it("未配置 slug：点击先落库 active organization，再进入无 slug 设置页", async () => {
    const { container, unmount } = render();

    await act(async () => {
      container.querySelector<HTMLButtonElement>("button")?.click();
    });

    expect(mockSetActiveOrganization).toHaveBeenCalledWith({ organizationId: "org-1" });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/organization/settings" });

    unmount();
  });

  it("配置 slug：点击同样先落库，再导航到 {basePaths}/{slugPrefix}{slug}/settings（A-32）", async () => {
    slug = "acme";
    const { container, unmount } = render();

    await act(async () => {
      container.querySelector<HTMLButtonElement>("button")?.click();
    });

    expect(mockSetActiveOrganization).toHaveBeenCalledWith({ organizationId: "org-1" });
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/organization/acme/acme/settings",
    });

    unmount();
  });

  it("落库失败仍导航（组织数据源是路由 slug，不被写会话阻塞）", async () => {
    mockSetActiveOrganization.mockRejectedValueOnce(new Error("USER_IS_NOT_A_MEMBER"));
    const { container, unmount } = render();

    await act(async () => {
      container.querySelector<HTMLButtonElement>("button")?.click();
    });

    expect(mockNavigate).toHaveBeenCalledWith({ to: "/organization/settings" });
    unmount();
  });
});
