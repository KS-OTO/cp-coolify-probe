/// <reference lib="dom" />

/**
 * OrganizationView 测试。
 *
 * - 显式 organization：渲染名称、slug（slugPrefix 前缀）与当前成员角色徽标
 * - hideSlug：不渲染 slug；hideRole：不渲染角色徽标
 * - isPending：渲染骨架
 * - 未传 organization 且激活组织加载中：渲染骨架
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let activeOrganization: { id: string; name: string; slug: string } | undefined;
let activePending = false;
let membersData: { members: { userId: string; role: string }[] } | undefined = {
  members: [{ userId: "u1", role: "owner" }],
};
let hideSlug: boolean | undefined;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useAuthPlugin: () => ({
    roles: { owner: "Owner" },
    slugPrefix: "acme/",
    hideSlug,
  }),
  useSession: () => ({ data: { user: { id: "u1" } }, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: activePending }),
  useListOrganizationMembers: () => ({ data: membersData, isPending: false }),
}));

mock.module("./organization-logo", () => ({
  OrganizationLogo: () => React.createElement("span", { "data-testid": "org-logo" }),
}));

const { OrganizationView } = await import("./organization-view");

afterEach(() => {
  document.body.innerHTML = "";
  activeOrganization = undefined;
  activePending = false;
  membersData = { members: [{ userId: "u1", role: "owner" }] };
  hideSlug = undefined;
});

function render(props: React.ComponentProps<typeof OrganizationView> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationView, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationView", () => {
  it("渲染名称、带前缀的 slug 与成员角色徽标", () => {
    const { container, unmount } = render({
      organization: { id: "org-1", name: "Acme", slug: "acme" },
    });

    expect(container.querySelector('[data-testid="org-logo"]')).not.toBeNull();
    expect(container.textContent).toContain("Acme");
    expect(container.textContent).toContain("acme/acme");
    expect(container.textContent).toContain("Owner");

    unmount();
  });

  it("hideSlug：不渲染 slug", () => {
    const { container, unmount } = render({
      organization: { id: "org-1", name: "Acme", slug: "acme" },
      hideSlug: true,
    });

    expect(container.textContent).toContain("Acme");
    expect(container.textContent).not.toContain("acme/acme");

    unmount();
  });

  it("hideRole：不渲染角色徽标", () => {
    const { container, unmount } = render({
      organization: { id: "org-1", name: "Acme", slug: "acme" },
      hideRole: true,
    });

    expect(container.textContent).not.toContain("Owner");
    unmount();
  });

  it("isPending：渲染骨架", () => {
    const { container, unmount } = render({ isPending: true });
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    unmount();
  });

  it("未传 organization 且激活组织加载中：渲染骨架", () => {
    activePending = true;
    const { container, unmount } = render();
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    unmount();
  });

  it("未传 organization：回退到激活组织", () => {
    activeOrganization = { id: "org-2", name: "Globex", slug: "globex" };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Globex");
    expect(container.textContent).toContain("acme/globex");

    unmount();
  });

  it("插件 hideSlug 作为默认值（显式 props 覆盖）", () => {
    hideSlug = true;
    const { container, unmount } = render({
      organization: { id: "org-1", name: "Acme", slug: "acme" },
    });
    expect(container.textContent).not.toContain("acme/acme");
    unmount();
  });

  it("无角色映射时回退为原始 role", () => {
    membersData = { members: [{ userId: "u1", role: "custom-role" }] };
    const { container, unmount } = render({
      organization: { id: "org-1", name: "Acme", slug: "acme" },
    });

    expect(container.textContent).toContain("custom-role");
    unmount();
  });
});
