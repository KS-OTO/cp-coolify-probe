/// <reference lib="dom" />

/**
 * SidebarLayout 测试（v2.2 用户区迁移官方 UserButton 后）。
 *
 * - 渲染 AppSidebar + 顶栏 + children
 * - 主题切换按钮调用 setPreference
 * - 用户区由官方 UserButton 承担（本测试 mock useAuth/useSession 提供
 *   上下文；UserButton 自身行为由其组件契约测试覆盖）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockPush = mock(() => {});
const mockReplace = mock(() => {});
const mockSetPreference = mock(() => {});
const mockUseLocale = mock(() => ({}));
const mockUseIntlayer = mock(() => ({}));
const mockUseTheme = mock(() => ({}));
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockUseSetActiveSession = mock(() => ({}));
const mockGetLocalizedUrl = mock(() => "");
/** 当前路径（默认 admin/users；扩展面包屑用例覆写为 /admin/rule-data） */
const mockPathname = mock(() => "/zh-CN/admin/users");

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

mock.module("@/components/theme-provider", () => ({
  useTheme: mockUseTheme,
}));

// 官方 UserButton 依赖的 Auth 上下文（useAuth）+ 会话查询
mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: mockUseSetActiveSession,
}));

mock.module("@/components/auth/use-is-hydrated", () => ({
  useIsHydrated: () => true,
}));

mock.module("./AppSidebar", () => ({
  default: ({ layoutType, isAdmin }: { layoutType: string; isAdmin?: boolean }) =>
    React.createElement("div", {
      "data-testid": "app-sidebar",
      "data-layout": layoutType,
      "data-admin": String(isAdmin),
    }),
}));

// AppSidebar.helpers 用真实实现（resolveRouteConfig + findRouteTrail）——
// 面包屑与菜单同源取数是本组件的契约，mock 掉反而掩盖接缝分叉

const { default: SidebarLayout } = await import("./SidebarLayout");

/** 官方 UserButton 需要的 Auth 上下文最小 stub */
const AUTH_CONTEXT = {
  authClient: { id: "auth-client-stub" },
  basePaths: { auth: "/auth", settings: "/dashboard/settings" },
  viewPaths: {
    auth: {
      redirect: "redirect",
      signIn: "sign-in",
      signUp: "sign-up",
      forgotPassword: "forgot-password",
      resetPassword: "reset-password",
      resetLinkSent: "reset-link-sent",
      signOut: "sign-out",
      verifyEmail: "verify-email",
    },
    settings: { account: "account", security: "security" },
  },
  localization: {
    auth: {
      account: "账户",
      signIn: "登录",
      signUp: "注册",
      signOut: "退出登录",
    },
    settings: {
      settings: "设置",
      account: "账户",
      security: "安全",
    },
  },
  plugins: [],
  navigate: ({ to }: { to: string }) => mockPush(to),
};

/** 已登录会话 stub */
const SESSION = {
  user: {
    id: "u1",
    name: "Alice",
    email: "alice@example.com",
    emailVerified: true,
    image: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
};

function renderLayout(props?: { children?: React.ReactNode; layoutType?: string; isAdmin?: boolean }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        SidebarLayout,
        props ?? {},
        props?.children ?? React.createElement("main", { "data-testid": "page" }, "页面内容"),
      ),
    );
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
  mockReplace.mockReset();
  mockSetPreference.mockReset();
  mockPathname.mockReset();
  mockPathname.mockReturnValue("/zh-CN/admin/users");
  mockUseLocale.mockReset();
  mockUseLocale.mockReturnValue({
    locale: "zh-CN",
    availableLocales: ["zh-CN", "en"],
    setLocale: mock(() => {}),
  });
  mockUseIntlayer.mockReset();
  // 双形态节点：可渲染（String 对象）+ .value 可访问（与生产 IntlayerNode 一致）
  const n = (v: string) => Object.assign(new String(v), { value: v });
  mockUseIntlayer.mockReturnValue({
    "layout.theme.light": n("切换亮色模式"),
    "layout.theme.dark": n("切换暗色模式"),
    "layout.language.switch": n("切换语言"),
    "layout.sidebar.nav": n("导航"),
    "layout.sidebar.toggle": n("切换侧边栏"),
    "layout.breadcrumb.home": n("首页"),
    "nav.admin.dashboard": n("工作台"),
    "nav.admin.groupUsersOrgs": n("用户与组织"),
    "nav.admin.groupAuthSecurity": n("认证与安全"),
    "nav.admin.users": n("用户管理"),
    "nav.admin.loginLog": n("登录日志"),
    "nav.admin.userData": n("用户数据"),
    "nav.admin.ruleData": n("用户规则数据"),
  });
  mockUseTheme.mockReset();
  mockUseTheme.mockReturnValue({ resolvedMode: "light", setPreference: mockSetPreference });
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(AUTH_CONTEXT);
  mockUseSession.mockReset();
  mockUseSession.mockReturnValue({ data: SESSION, isPending: false });
  mockUseSetActiveSession.mockReset();
  mockUseSetActiveSession.mockReturnValue({ isPending: false });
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

describe("SidebarLayout", () => {
  it("渲染 AppSidebar、children 与模板化顶栏（trigger + Separator + 面包屑）", () => {
    // admin 布局 + 默认路径 /zh-CN/admin/users：真实 findRouteTrail 产生非空链路，
    // 面包屑渲染（AppSidebar.helpers 不再 mock——同源契约，见文件头注）
    const { container, unmount } = renderLayout({ layoutType: "admin", isAdmin: true });
    expect(container.querySelector('[data-testid="app-sidebar"]')?.getAttribute("data-layout")).toBe("admin");
    expect(container.querySelector('[data-testid="page"]')?.textContent).toBe("页面内容");
    // sidebar-08 header：h-16 + SidebarTrigger + Separator + 面包屑
    const header = container.querySelector("header");
    expect(header?.className).toContain("h-16");
    expect(header?.querySelector('[data-slot="sidebar-trigger"]')).not.toBeNull();
    expect(header?.querySelector('[data-slot="separator"]')).not.toBeNull();
    expect(header?.textContent).toContain("首页");
    unmount();
  });

  it("主题切换与用户区已移至侧边栏（顶栏不再承载）", () => {
    const { container, unmount } = renderLayout();
    const header = container.querySelector("header");
    expect(header?.querySelector('button[aria-label*="切换"]')).toBeNull();
    expect(header?.textContent).not.toContain("Alice");
    unmount();
  });

  it("admin 布局扩展菜单页 → 面包屑与菜单同源识别「用户数据/用户规则数据」", () => {
    // 接缝回归（2026-09-21 排查）：SidebarLayout 此前直取原始 adminRouteConfig、
    // 不 merge 导航扩展——侧边栏可见的页面在面包屑里"不存在"
    mockPathname.mockReturnValue("/zh-CN/admin/rule-data");
    const { container, unmount } = renderLayout({ layoutType: "admin", isAdmin: true });
    const header = container.querySelector("header");
    expect(header?.textContent).toContain("用户数据");
    expect(header?.textContent).toContain("用户规则数据");
    unmount();
  });

  it("分组菜单页 → 面包屑展示业务域标题与叶子页，分组节点不渲染链接（防 404）", () => {
    mockPathname.mockReturnValue("/zh-CN/admin/audit/login-log");
    const { container, unmount } = renderLayout({ layoutType: "admin", isAdmin: true });
    const header = container.querySelector("header");
    expect(header?.textContent).toContain("认证与安全");
    // 登录日志已是「认证与安全」的直接子项（旧 /admin/audit 分组节点已移除）
    expect(header?.textContent).toContain("登录日志");
    expect(header?.textContent).not.toContain("日志审计");
    // 分组节点（认证与安全）无对应页面，面包屑不得链接过去
    expect(header?.querySelector('a[href="/zh-CN/admin/auth-security"]')).toBeNull();
    expect(header?.querySelector('a[href="/zh-CN/admin/audit"]')).toBeNull();
    unmount();
  });
});
