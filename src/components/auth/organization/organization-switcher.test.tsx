/// <reference lib="dom" />

/**
 * OrganizationSwitcher 测试。
 *
 * - 有激活组织：触发器显示组织名，菜单头部含 manage 链接
 * - 其他组织：点击 → setActiveOrganization（未配置 slug）
 * - 配置 slug：点击其他组织 → navigate 到该组织设置页
 * - hideCreate / hidePersonal 控制对应菜单项
 * - 无会话：触发器禁用
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockNavigate = mock(() => {});
const mockSetActiveOrganization = mock(async () => ({ id: "org" }));

let slug: string | undefined;
let sessionData: { user: { id: string; name: string; email: string } } | null = {
  user: { id: "u1", name: "Ada", email: "ada@example.com" },
};
let activeOrganization: { id: string; name: string; slug: string } | null = {
  id: "org-1",
  name: "Acme",
  slug: "acme",
};
let organizations: { id: string; name: string; slug: string }[] = [{ id: "org-2", name: "Globex", slug: "globex" }];
/** 激活组织查询忙碌态（驱动触发器骨架分支） */
let activeOrgPending = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    basePaths: { organization: "/organization", settings: "/settings" },
    localization: { settings: { account: "account", settings: "Settings" } },
    navigate: mockNavigate,
    viewPaths: { settings: { account: "account" } },
    Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
      React.createElement("a", { href }, children),
  }),
  useAuthPlugin: () => ({
    localization: {
      organization: "Organization",
      manage: "Manage",
      createOrganization: "Create organization",
    },
    viewPaths: { organization: { settings: "settings" } },
    slug,
    slugPrefix: "",
    hideSlug: true,
  }),
  useSession: () => ({ data: sessionData, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: activeOrgPending }),
  useListOrganizations: () => ({ data: organizations, isPending: false }),
  useSetActiveOrganization: () => ({
    // 组件用 mutateAsync：先 await 官方 set-active 落库，再导航（A-32）
    mutateAsync: mockSetActiveOrganization,
    isPending: false,
  }),
}));

mock.module("../user/user-view", () => ({
  UserView: ({ hideSubtitle }: { hideSubtitle?: boolean }) =>
    React.createElement("span", { "data-testid": "user-view", "data-sub": String(hideSubtitle) }, "Ada"),
}));

mock.module("./organization-view", () => ({
  OrganizationView: ({ organization }: { organization?: { name: string } }) =>
    React.createElement(
      "span",
      { "data-testid": "org-view" },
      organization?.name ?? activeOrganization?.name ?? "current",
    ),
}));

mock.module("./create-organization-dialog", () => ({
  CreateOrganizationDialog: ({ open }: { open: boolean }) =>
    React.createElement("div", { "data-testid": "create-dialog", "data-open": String(open) }),
}));

type StubProps = { children?: React.ReactNode; onClick?: () => void; disabled?: boolean };

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled }: StubProps) =>
    React.createElement("button", { type: "button", disabled }, children),
  DropdownMenuContent: ({ children }: StubProps) =>
    React.createElement("div", { "data-slot": "dropdown-menu-content" }, children),
  DropdownMenuItem: ({ children, onClick }: StubProps) =>
    React.createElement("button", { type: "button", onClick }, children),
  DropdownMenuSeparator: () => React.createElement("hr", { "data-slot": "dropdown-menu-separator" }),
}));

const { OrganizationSwitcher } = await import("./organization-switcher");

afterEach(() => {
  document.body.innerHTML = "";
  slug = undefined;
  sessionData = { user: { id: "u1", name: "Ada", email: "ada@example.com" } };
  activeOrganization = { id: "org-1", name: "Acme", slug: "acme" };
  organizations = [{ id: "org-2", name: "Globex", slug: "globex" }];
  activeOrgPending = false;
  mockNavigate.mockReset();
  mockSetActiveOrganization.mockReset();
});

function render(props: Partial<React.ComponentProps<typeof OrganizationSwitcher>> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationSwitcher, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function menuItems(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-content"] button'));
}

describe("OrganizationSwitcher", () => {
  it("有激活组织：触发器显示组织名，头部含 manage 链接", () => {
    const { container, unmount } = render();

    expect(container.querySelector("button")?.textContent).toContain("Acme");
    expect(container.querySelector('a[href="/organization/settings"]')).not.toBeNull();

    unmount();
  });

  it("其他组织：点击 → 官方 set-active 落库后导航到 @slug 形态（A-32）", async () => {
    const { container, unmount } = render();

    const globex = menuItems(container).find((item) => item.textContent?.includes("Globex"));
    expect(globex).not.toBeUndefined();
    await act(async () => {
      globex?.click();
    });

    expect(mockSetActiveOrganization).toHaveBeenCalledWith({ organizationId: "org-2" });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/organization/globex/settings" });

    unmount();
  });

  it("个人账户项：set-active(null) 落库后回个人账户设置页", async () => {
    const { container, unmount } = render();

    const personal = menuItems(container).at(0);
    await act(async () => {
      personal?.click();
    });

    expect(mockSetActiveOrganization).toHaveBeenCalledWith({ organizationId: null });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/settings/account" });

    unmount();
  });

  it("配置 slug：点击其他组织同样先落库再导航（不再只导航导致 active org 恒空）", async () => {
    slug = "acme";
    const { container, unmount } = render();

    const globex = menuItems(container).find((item) => item.textContent?.includes("Globex"));
    await act(async () => {
      globex?.click();
    });

    expect(mockSetActiveOrganization).toHaveBeenCalledWith({ organizationId: "org-2" });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/organization/globex/settings" });

    unmount();
  });

  it("落库失败不阻断导航（权限数据源仍是路由 slug）", async () => {
    mockSetActiveOrganization.mockRejectedValueOnce(new Error("FORBIDDEN"));
    const { container, unmount } = render();

    const globex = menuItems(container).find((item) => item.textContent?.includes("Globex"));
    await act(async () => {
      globex?.click();
    });

    expect(mockNavigate).toHaveBeenCalledWith({ to: "/organization/globex/settings" });
    unmount();
  });

  it("setActive 回调优先于内部切换逻辑", () => {
    const setActive = mock(() => {});
    const { container, unmount } = render({ setActive });

    const globex = menuItems(container).find((item) => item.textContent?.includes("Globex"));
    act(() => globex?.click());

    expect(setActive).toHaveBeenCalledWith(organizations[0]);
    expect(mockSetActiveOrganization).not.toHaveBeenCalled();

    unmount();
  });

  it("hideCreate：不渲染创建项；hidePersonal：不渲染个人项", () => {
    const { container, unmount } = render({ hideCreate: true, hidePersonal: true });
    const texts = menuItems(container).map((item) => item.textContent);
    expect(texts.some((text) => text?.includes("Create organization"))).toBe(false);
    expect(texts.some((text) => text?.includes("current"))).toBe(false);
    unmount();
  });

  it("无会话：触发器禁用", () => {
    sessionData = null;
    const { container, unmount } = render();

    expect(container.querySelector("button")?.disabled).toBe(true);
    unmount();
  });

  it("创建组织菜单项打开对话框", () => {
    const { container, unmount } = render();

    const create = menuItems(container).find((item) => item.textContent?.includes("Create organization"));
    act(() => create?.click());

    expect(container.querySelector('[data-testid="create-dialog"]')?.getAttribute("data-open")).toBe("true");

    unmount();
  });

  // A-32 触发器三态渲染（官方默认触发器分支，不传自定义 trigger）
  it("激活组织查询中：触发器渲染骨架态", () => {
    activeOrganization = null;
    activeOrgPending = true;
    const { container, unmount } = render();

    expect(container.querySelector('[data-testid="org-view"]')).not.toBeNull();
    unmount();
  });

  it("无激活组织且有会话：触发器与头部回落到个人账户视图", () => {
    activeOrganization = null;
    const { container, unmount } = render();

    expect(container.querySelectorAll('[data-testid="user-view"]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('a[href="/settings/account"]')).not.toBeNull();
    unmount();
  });

  it("无激活组织且 hidePersonal：触发器回落占位文案", () => {
    activeOrganization = null;
    const { container, unmount } = render({ hidePersonal: true });

    expect(container.textContent).toContain("Organization");
    unmount();
  });
});
