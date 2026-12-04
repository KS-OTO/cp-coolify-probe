/// <reference lib="dom" />

/**
 * AppSidebar 测试。
 *
 * - 数据驱动菜单：翻译后的顶层/子菜单渲染；hideInMenu 项隐藏
 * - 管理员注入 /admin 入口（仅 dashboard 布局 + isAdmin）
 * - 菜单点击 → router.push(getLocalizedUrl(path, locale))
 * - 纯函数（findRouteTrail 等）已移至 AppSidebar.helpers.test.ts
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockPush = mock(() => {});
const mockReplace = mock(() => {});
const mockPathname = mock(() => "/dashboard");
const mockUseLocale = mock(() => ({}));
const mockUseIntlayer = mock(() => ({}));
const mockGetLocalizedUrl = mock(() => "");

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  usePathname: mockPathname,
}));

mock.module("next-intlayer", () => ({
  useLocale: mockUseLocale,
  useIntlayer: mockUseIntlayer,
}));

mock.module("intlayer", () => ({
  getLocalizedUrl: mockGetLocalizedUrl,
}));

mock.module("@/components/layout/LanguageSwitcher", () => ({
  default: ({ compact }: { compact?: boolean }) =>
    React.createElement("div", { "data-testid": "language-switcher", "data-compact": String(compact) }),
}));

// OrganizationSwitcher（官方 organization 插件）依赖 AuthProvider 上下文：本测试只验菜单装配；
// 但 trigger（当前组织名，A-32）由 AppSidebar 自身渲染，故替身需把 trigger 挂出来
let mockPluginSlug: string | null | undefined = undefined;
let mockActiveOrganization: { id: string; name: string; slug: string } | null = null;
let mockOrganizations: { id: string; name: string; slug: string }[] = [];

mock.module("@/components/auth/organization/organization-switcher", async () => {
  // trigger（当前组织名，A-32）由 AppSidebar 自身渲染；其内部是 DropdownMenuTrigger，
  // 必须挂在 DropdownMenu 下，故替身只做「包一层菜单容器 + 原样挂载 trigger」
  const { DropdownMenu } = await import("@/components/ui/dropdown-menu");
  return {
    OrganizationSwitcher: ({ trigger }: { trigger?: React.ReactNode }) =>
      React.createElement(DropdownMenu, { open: false }, trigger),
  };
});

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  useActiveOrganization: () => ({ data: mockActiveOrganization, isPending: false }),
  useListOrganizations: () => ({ data: mockOrganizations, isPending: false }),
}));

// 待处理邀请角标依赖官方 query hooks（react-query 上下文）；本测试只验菜单装配，
// 角标自身的取数/门槛/渲染由 organization-invitation-badge.test.tsx 覆盖
mock.module("@/components/auth/organization/organization-invitation-badge", () => ({
  OrganizationInvitationBadge: () => React.createElement("div", { "data-testid": "organization-invitation-badge" }),
}));

// NavSecondary（主题切换）与 NavUser（用户卡）依赖
mock.module("@/components/theme-provider", () => ({
  useTheme: () => ({ resolvedMode: "light", setPreference: mockSetPreference }),
}));
mock.module("@/components/auth/use-is-hydrated", () => ({
  useIsHydrated: () => true,
}));
const mockSetPreference = mock(() => {});
const mockNavigate = mock(() => {});
mock.module("@better-auth-ui/react", () => ({
  // issue #73：NavUser 登出改经 basePaths/viewPaths 拼官方登出页路径——mock 需补齐
  useAuth: () => ({
    authClient: { id: "auth-client-stub" },
    navigate: mockNavigate,
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in", signUp: "sign-up", signOut: "sign-out" } },
  }),
  useSession: () => ({ data: null, isPending: false }),
  useSignOut: () => ({ mutate: mock(() => {}) }),
  // 组织触发器（A-32）读插件三态 slug 与本地化文案
  useAuthPlugin: () => ({
    localization: { organizations: "组织" },
    slug: mockPluginSlug,
    slugPrefix: "@",
  }),
}));

import { SidebarProvider } from "@/components/ui/sidebar";

import AppSidebar from "./AppSidebar";

const layoutDict: Record<string, string | { value: string }> = {
  "layout.sidebar.nav": "导航",
  "layout.sidebar.toggle": "切换侧边栏",
  "layout.sidebar.title": "侧边栏",
  "layout.sidebar.description": "显示移动端侧边栏。",
  "nav.dashboard.home": "首页",
  "nav.dashboard.apiKeys": "API Keys",
  "nav.dashboard.settings": "设置",
  "nav.dashboard.settingsProfile": "个人资料",
  "nav.dashboard.settingsSecurity": "安全",
  "nav.dashboard.settingsApiKeys": "API Keys",
  "nav.dashboard.settingsPreferences": "偏好",
  "nav.admin": "管理后台",
  "nav.admin.userData": "用户数据",
  "nav.admin.ruleData": "用户规则数据",
  // NavSecondary 消费的节点（双形态：可渲染 + .value）
  "layout.theme.light": Object.assign(new String("切换亮色模式"), { value: "切换亮色模式" }),
  "layout.theme.dark": Object.assign(new String("切换暗色模式"), { value: "切换暗色模式" }),
  "layout.language.switch": Object.assign(new String("切换语言"), { value: "切换语言" }),
  "layout.header.user": "用户",
  "layout.userMenu.signUp": "注册",
  "layout.userMenu.account": "账户",
  "layout.userMenu.logout": "退出登录",
};

function renderSidebar(props: { layoutType: "dashboard" | "admin"; isAdmin?: boolean }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SidebarProvider, null, React.createElement(AppSidebar, props)));
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  mockPush.mockReset();
  mockPluginSlug = undefined;
  mockActiveOrganization = null;
  mockOrganizations = [];
  mockReplace.mockReset();
  mockPathname.mockReset();
  mockPathname.mockReturnValue("/dashboard");
  mockUseLocale.mockReset();
  mockUseLocale.mockReturnValue({ locale: "zh-CN", availableLocales: ["zh-CN", "en"], setLocale: mock(() => {}) });
  mockUseIntlayer.mockReset();
  mockUseIntlayer.mockReturnValue(layoutDict);
  mockGetLocalizedUrl.mockReset();
  mockGetLocalizedUrl.mockImplementation((path: string, locale: string) => `/${locale}${path}`);
  globalThis.matchMedia ??= (q: string) =>
    ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      media: q,
      onchange: null,
    }) as MediaQueryList;
});

describe("AppSidebar", () => {
  it("渲染导航标签与翻译后的菜单项", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.textContent).toContain("导航");
    expect(container.textContent).toContain("首页");
    expect(container.textContent).toContain("API Keys");
    expect(container.textContent).toContain("设置");
    unmount();
  });

  it("hideInMenu 路由不出现在菜单中", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.textContent).not.toContain("修改密码");
    unmount();
  });

  it("菜单链接使用本地化 URL", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('a[href="/zh-CN/dashboard"]')).not.toBeNull();
    // #135/#136：API Keys 入口并入个人设置（settings/api-keys）
    expect(container.querySelector('a[href="/zh-CN/dashboard/settings/api-keys"]')).not.toBeNull();
    unmount();
  });

  it("菜单项为 Next Link（href 本地化，无 router.push 双重导航）", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    const link = container.querySelector('a[href="/zh-CN/dashboard/settings/api-keys"]') as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(link.getAttribute("href")).toBe("/zh-CN/dashboard/settings/api-keys");
    expect(mockPush).not.toHaveBeenCalled();
    unmount();
  });

  it("dashboard 布局 + isAdmin → 注入管理后台入口", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard", isAdmin: true });
    expect(container.querySelector('a[href="/zh-CN/admin"]')?.textContent).toContain("管理后台");
    unmount();
  });

  it("admin 布局 + 管理员 → 渲染「用户数据」组与「用户规则数据」子项（回归：字典 key 不得被置空）", () => {
    const { container, unmount } = renderSidebar({ layoutType: "admin", isAdmin: true });
    // 一级组标题（翻译管线产出，非空）
    expect(container.textContent).toContain("用户数据");
    // 子项链接 + 文案
    const link = container.querySelector('a[href="/zh-CN/admin/rule-data"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("用户规则数据");
    unmount();
  });

  it("admin 布局：日志页作为「认证与安全」直接子项渲染（回归：三级子项被侧边栏吞掉）", () => {
    const { container, unmount } = renderSidebar({ layoutType: "admin", isAdmin: true });
    expect(container.querySelector('a[href="/zh-CN/admin/audit/login-log"]')).not.toBeNull();
    expect(container.querySelector('a[href="/zh-CN/admin/audit/operation-log"]')).not.toBeNull();
    // 旧分组节点 /admin/audit 无对应页面，菜单里不得出现该链接（防 404）
    expect(container.querySelector('a[href="/zh-CN/admin/audit"]')).toBeNull();
    unmount();
  });

  it("admin 布局 + 非管理员 → 「用户规则数据」入口隐藏（requiresAdmin fail-closed）", () => {
    const { container, unmount } = renderSidebar({ layoutType: "admin", isAdmin: false });
    expect(container.querySelector('a[href="/zh-CN/admin/rule-data"]')).toBeNull();
    unmount();
  });

  it("非管理员 → 无管理后台入口", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('a[href="/zh-CN/admin"]')).toBeNull();
    unmount();
  });

  it("渲染导航菜单与底部用户卡（语言/主题已移入用户菜单）", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    // NavSecondary 已移除：语言切换器不再直接渲染于侧边栏
    expect(container.querySelector('[data-testid="language-switcher"]')).toBeNull();
    // 真实 NavMain 渲染（导航组标题）
    expect(container.textContent).toContain("导航");
    unmount();
  });

  // A-32/A-44：侧边栏当前组织名以「路由 slug 优先 → 会话 active org → 占位」取值
  it("@slug 形态：触发器显示路由对应组织名", () => {
    mockPluginSlug = "acme";
    mockOrganizations = [
      { id: "o1", name: "Acme Corp", slug: "acme" },
      { id: "o2", name: "Other", slug: "other" },
    ];
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('[data-testid="organization-switcher-trigger"]')?.textContent).toContain(
      "Acme Corp",
    );
    unmount();
  });

  it("无 slug 形态：触发器回落到会话 active organization", () => {
    mockPluginSlug = undefined;
    mockActiveOrganization = { id: "o9", name: "Acme Active", slug: "acme-active" };
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('[data-testid="organization-switcher-trigger"]')?.textContent).toContain(
      "Acme Active",
    );
    unmount();
  });

  it("个人路由且无任何组织：触发器显示「组织」占位", () => {
    mockPluginSlug = null;
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('[data-testid="organization-switcher-trigger"]')?.textContent).toContain("组织");
    unmount();
  });

  it("@slug 未命中组织列表时回落（不误显示他人租户名）", () => {
    mockPluginSlug = "ghost";
    mockOrganizations = [{ id: "o1", name: "Acme Corp", slug: "acme" }];
    mockActiveOrganization = { id: "o2", name: "Fallback Org", slug: "fallback" };
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('[data-testid="organization-switcher-trigger"]')?.textContent).toContain(
      "Fallback Org",
    );
    unmount();
  });

  it("A-31：组织/邀请入口进入用户前台菜单", () => {
    const { container, unmount } = renderSidebar({ layoutType: "dashboard" });
    expect(container.querySelector('a[href="/zh-CN/dashboard/settings/organizations"]')).not.toBeNull();
    unmount();
  });
});
