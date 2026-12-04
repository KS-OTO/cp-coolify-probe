/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为已登录用户，个人主页应展示欢迎标题、统计卡片、最近活动和快捷入口。
 * 管理员可见"管理后台"入口，普通用户不可见。
 */
import { describe, it, expect, mock, afterEach, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  /* ok */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

const mockPush = mock(() => {});

mock.module("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

mock.module("@/lib/auth/client", () => ({
  authClient: { id: "auth-client-stub" },
}));

/** 可变会话：按用例切换角色（role=admin 显示管理后台入口） */
let sessionUser: { id: string; name: string; role?: string } = { id: "u1", name: "张三" };
mock.module("@better-auth-ui/react", () => ({
  useSession: () => ({ data: { user: sessionUser }, isPending: false }),
}));

// React Query mock：返回已加载概览（2026-08 体验审查后 dashboard 改 useQuery）
const mockOverview = {
  stats: { loginCount: 3, activeSessions: 1, unreadNotifications: 2 },
  activities: [{ id: "a1", createdAt: new Date().toISOString(), result: "success", failReason: null }],
};

/** 公告列表夹具（置顶徽标 + 普通公告） */
const announcementRows = [
  { id: "n1", title: "公告一", isPinned: true, createdAt: "2026-09-01T08:00:00Z" },
  { id: "n2", title: "公告二", isPinned: false, createdAt: "2026-09-02T08:00:00Z" },
];

/** useQuery 可变状态：按 queryKey 分桶返回，refetch 可断言 */
interface QueryState {
  data: unknown;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => void;
}

function makeQueryState(data: unknown, overrides: Partial<Omit<QueryState, "refetch">> = {}): QueryState {
  return { data, isPending: false, isError: false, isFetching: false, refetch: mock(() => {}), ...overrides };
}

let overviewState = makeQueryState(mockOverview);
let announcementsState = makeQueryState(announcementRows);
const capturedQueries = new Map<string, { queryFn: () => Promise<unknown> }>();

mock.module("@tanstack/react-query", () => ({
  useQuery: (options: { queryKey: unknown[]; enabled?: boolean; queryFn?: () => Promise<unknown> }) => {
    const key = String(options.queryKey[1]);
    if (options.queryFn) {
      capturedQueries.set(key, { queryFn: options.queryFn });
    }
    const state = key === "overview" ? overviewState : announcementsState;
    return {
      data: state.data,
      isPending: state.isPending,
      isError: state.isError,
      isFetching: state.isFetching,
      refetch: state.refetch,
    };
  },
}));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "dashboard") {
      return {
        recentAnnouncements: "最新公告",
        announcementViewAll: "查看全部",
        announcementPinned: "置顶",
        announcementEmpty: "暂无公告",
        announcementError: "公告加载失败",
        welcome: "欢迎回来，{name}",
        subtitle: "这是您的工作台概览",
        defaultUserName: "用户",
        statsLogins: "登录次数",
        statsSessions: "活跃会话",
        statsNotifications: "未读通知",
        recentActivity: "最近活动",
        activitySuccess: "登录成功",
        activityFail: "登录失败",
        activityResult: "结果",
        activityTime: "时间",
        quickActions: "快捷入口",
        goSettings: "个人设置",
        goApiKeys: "API Keys",
        goSecurity: "安全设置",
        goAdmin: "管理后台",
        activityEmpty: "暂无活动",
        activityError: "活动加载失败",
        retry: "重试",
      };
    }
    return {};
  },
}));

/** actions 可变返回：queryFn 直接调用时按用例切换成功/失败 */
let overviewActionResult: { ok: boolean; data?: unknown; error?: { message: string } } = {
  ok: true,
  data: mockOverview,
};
let announcementsActionResult: { ok: boolean; data?: unknown; error?: { message: string } } = {
  ok: true,
  data: announcementRows,
};
mock.module("@/actions/dashboard", () => ({
  getMyDashboardOverview: async () => overviewActionResult,
  getRecentAnnouncements: async () => announcementsActionResult,
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatRelativeTime: () => "刚刚" }),
}));

import DashboardPage from "./page";

function render(ui: React.ReactElement) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  act(() => root.render(ui));
  return {
    c,
    u: () => {
      act(() => root.unmount());
      document.body.removeChild(c);
    },
  };
}
/** 每个用例前恢复夹具，避免可变 mock 状态串场 */
function resetFixtures() {
  sessionUser = { id: "u1", name: "张三" };
  overviewState = makeQueryState(mockOverview);
  announcementsState = makeQueryState(announcementRows);
  overviewActionResult = { ok: true, data: mockOverview };
  announcementsActionResult = { ok: true, data: announcementRows };
  capturedQueries.clear();
}
beforeEach(resetFixtures);

/** 渲染页面并返回容器（自动在用例结束前卸载由调用方处理） */
function renderPage() {
  return render(React.createElement(DashboardPage));
}

/** 点击包含指定文案的按钮 */
function clickButton(container: HTMLElement, text: string) {
  const button = [...container.querySelectorAll("button")].find((entry) => entry.textContent?.includes(text));
  expect(button, `应存在「${text}」按钮`).toBeDefined();
  act(() => button!.click());
}

describe("DashboardPage（个人主页 U01）", () => {
  it("应渲染而不崩溃（普通用户）", () => {
    const { c, u } = render(React.createElement(DashboardPage));
    expect(c).not.toBeNull();
    u();
  });

  it("应渲染页面标题（欢迎语）", () => {
    const { c, u } = render(React.createElement(DashboardPage));
    const heading = c.querySelector("h1");
    expect(heading).not.toBeNull();
    expect(heading?.textContent).toContain("欢迎回来");
    u();
  });

  it("应渲染统计卡片", () => {
    const { c, u } = render(React.createElement(DashboardPage));
    expect(c.querySelectorAll('[data-slot="card"]').length).toBeGreaterThanOrEqual(3);
    u();
  });

  it("快捷入口与「查看全部」按钮跳转对应路由", () => {
    const { c, u } = renderPage();
    clickButton(c, "API Keys");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/dashboard/settings/api-keys");
    clickButton(c, "个人设置");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/dashboard/settings/account");
    clickButton(c, "安全设置");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/dashboard/settings/security");
    clickButton(c, "查看全部");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/announcements");
    u();
  });

  it("默认不显示管理后台入口（非管理员）", () => {
    const { c, u } = render(React.createElement(DashboardPage));
    expect(c.textContent).not.toContain("管理后台");
    u();
  });

  it("管理员可见管理后台入口并跳转", () => {
    sessionUser = { id: "u1", name: "张三", role: "admin" };
    const { c, u } = renderPage();
    expect(c.textContent).toContain("管理后台");
    clickButton(c, "管理后台");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/admin");
    u();
  });

  it("公告区加载失败时显示错误文案", () => {
    announcementsState = makeQueryState(undefined, { isError: true });
    const { c, u } = renderPage();
    expect(c.textContent).toContain("公告加载失败");
    u();
  });

  it("公告区加载中时显示骨架屏", () => {
    announcementsState = makeQueryState(undefined, { isPending: true });
    const { c, u } = renderPage();
    expect(c.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
    u();
  });

  it("公告区为空时显示空态", () => {
    announcementsState = makeQueryState([]);
    const { c, u } = renderPage();
    expect(c.textContent).toContain("暂无公告");
    u();
  });

  it("公告列表渲染置顶徽标并可跳转详情", () => {
    const { c, u } = renderPage();
    expect(c.textContent).toContain("公告一");
    expect(c.textContent).toContain("公告二");
    expect(c.textContent).toContain("置顶");
    clickButton(c, "公告一");
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/announcements/n1");
    u();
  });

  it("活动区加载失败时显示重试入口并触发 refetch", () => {
    const refetch = mock(() => {});
    overviewState = { ...makeQueryState(undefined, { isError: true }), refetch };
    const { c, u } = renderPage();
    expect(c.textContent).toContain("活动加载失败");
    clickButton(c, "重试");
    expect(refetch).toHaveBeenCalled();
    u();
  });

  it("公告区无数据且非加载中时不渲染内容（静默隐藏）", () => {
    announcementsState = makeQueryState(undefined);
    const { c, u } = renderPage();
    expect(c.textContent).not.toContain("暂无公告");
    expect(c.textContent).not.toContain("公告加载失败");
    u();
  });

  it("活动区加载中时显示骨架屏", () => {
    overviewState = makeQueryState(undefined, { isPending: true });
    const { c, u } = renderPage();
    expect(c.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(3);
    u();
  });

  it("活动区无数据且非加载中时显示空态", () => {
    overviewState = makeQueryState(undefined);
    const { c, u } = renderPage();
    expect(c.textContent).toContain("暂无活动");
    u();
  });

  it("活动列表为空时显示空态", () => {
    overviewState = makeQueryState({ stats: mockOverview.stats, activities: [] });
    const { c, u } = renderPage();
    expect(c.textContent).toContain("暂无活动");
    u();
  });

  it("概览查询函数成功透传数据、失败抛出服务端错误", async () => {
    const { u } = renderPage();
    u();
    const query = capturedQueries.get("overview");
    expect(query).toBeDefined();
    await expect(query!.queryFn()).resolves.toMatchObject({ stats: { loginCount: 3 } });
    overviewActionResult = { ok: false, error: { message: "会话过期" } };
    await expect(query!.queryFn()).rejects.toThrow("会话过期");
  });

  it("公告查询函数成功透传列表、失败抛出服务端错误", async () => {
    const { u } = renderPage();
    u();
    const query = capturedQueries.get("announcements");
    expect(query).toBeDefined();
    await expect(query!.queryFn()).resolves.toEqual(announcementRows);
    announcementsActionResult = { ok: false, error: { message: "公告服务不可用" } };
    await expect(query!.queryFn()).rejects.toThrow("公告服务不可用");
  });
});
