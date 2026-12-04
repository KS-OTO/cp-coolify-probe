/// <reference lib="dom" />

/**
 * 用户故事：
 * US-12（浏览公告列表）：作为访客访问 /<locale>/announcements 时，应看到展示中的公告
 * 列表（置顶标记、内容形态、发布时间）与跳转详情链接；无可见公告时展示空态；
 * 列表按 page 查询参数分页（非法页码回落第 1 页，越界页码钳制到末页）。
 * US-17（角色可见性）：匿名访客以 roles=null 查询，登录用户按会话角色过滤（服务端谓词）。
 * SEO：generateMetadata 输出字典标题/描述，非法 locale 回落默认语言 zh-CN。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

const dictModule = require("./page.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const zhDict = dictModule.default.content.translation["zh-CN"];
const enDict = dictModule.default.content.translation.en;

mock.module("server-only", () => ({}));

// 真实字典（require 读取，避免手抄文案漂移）
mock.module("intlayer", () => ({
  getIntlayer: (key: string, locale: string) => {
    if (key !== "announcements") return {};
    return locale === "en" ? enDict : zhDict;
  },
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

const mockList = mock(async () => ({ items: [], total: 0 }) as never);
mock.module("@/data/content", () => ({ listPublicAnnouncements: mockList }));

let mockSession: unknown = null;
mock.module("@/lib/auth/cached-session", () => ({
  getCachedSession: mock(async () => mockSession),
}));

mock.module("@/components/layout/PublicLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-slot="public-layout">{children}</div>,
}));

mock.module("@/components/semantic/EmptyState", () => ({
  default: ({ description }: { description?: string }) => <div data-slot="empty-state">{description}</div>,
}));

const { default: AnnouncementsPage, generateMetadata } = await import("./page");

const ALERT_ITEM = {
  id: "a1",
  title: "系统维护通知",
  contentType: "alert",
  alertVariant: "warning",
  isPinned: true,
  createdAt: "2026-08-01T00:00:00.000Z",
};
const RICH_ITEM = {
  id: "a2",
  title: "版本更新说明",
  contentType: "rich",
  alertVariant: null,
  isPinned: false,
  createdAt: "2026-07-01T00:00:00.000Z",
};

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 以给定查询参数渲染页面（走真实 SSR 数据链路） */
async function renderPage(overrides: { page?: string; locale?: string } = {}) {
  const tree = await AnnouncementsPage({
    searchParams: Promise.resolve(overrides.page === undefined ? {} : { page: overrides.page }),
    params: Promise.resolve({ locale: overrides.locale ?? "zh-CN" }),
  });
  return renderComponent(tree);
}

beforeEach(() => {
  mockList.mockReset();
  mockList.mockResolvedValue({ items: [], total: 0 } as never);
  mockSession = null;
});

describe("公开公告列表页（US-12 浏览列表 / US-17 角色可见性）", () => {
  it("无可见公告时展示空态，并以匿名角色（roles=null）查询 web 渠道第 1 页", async () => {
    const { container, unmount } = await renderPage();

    expect(container.textContent).toContain(zhDict.empty);
    expect(container.querySelector("[data-slot='empty-state']")).not.toBeNull();
    expect(mockList).toHaveBeenCalledTimes(1);
    const [channel, roles, , page, pageSize] = mockList.mock.calls[0] as unknown as [
      string,
      string[] | null,
      Date,
      number,
      number,
    ];
    expect(channel).toBe("web");
    expect(roles).toBeNull();
    expect(page).toBe(1);
    expect(pageSize).toBe(20);
    unmount();
  });

  it("渲染列表项：置顶标记、内容形态、发布时间与详情链接", async () => {
    mockList.mockResolvedValue({ items: [ALERT_ITEM, RICH_ITEM], total: 2 } as never);
    const { container, unmount } = await renderPage();

    expect(container.textContent).toContain("系统维护通知");
    expect(container.textContent).toContain("版本更新说明");
    expect(container.textContent).toContain(zhDict.pinned);
    expect(container.textContent).toContain(zhDict["type.alert"]);
    expect(container.textContent).toContain(zhDict["type.rich"]);
    // 发布时间经 Intl 格式化（zh-CN medium 形如 2026年8月1日）
    expect(container.textContent).toContain("2026");
    const links = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("/zh-CN/announcements/a1");
    expect(links).toContain("/zh-CN/announcements/a2");
    // 未置顶项不渲染置顶徽标：两条数据仅 1 处「置顶」文本
    expect(container.textContent?.split(zhDict.pinned).length).toBe(2);
    unmount();
  });

  it("登录用户按会话角色查询，locale 透传到详情链接", async () => {
    mockSession = { user: { id: "u1", role: "admin" } };
    mockList.mockResolvedValue({ items: [RICH_ITEM], total: 1 } as never);
    const { container, unmount } = await renderPage({ locale: "en" });

    const [, roles] = mockList.mock.calls[0] as unknown as [string, string[] | null];
    expect(roles).toEqual(["admin"]);
    expect(container.textContent).toContain(enDict["type.rich"]);
    const links = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("/en/announcements/a2");
    unmount();
  });

  it("会话用户无 role 字段时以空角色数组查询（不误判为管理员）", async () => {
    mockSession = { user: { id: "u2", name: "无角色用户" } };
    await renderPage();

    const [, roles] = mockList.mock.calls[0] as unknown as [string, string[] | null];
    expect(roles).toEqual([]);
  });

  it("非法页码（非整数）回落第 1 页，且不触发二次查询", async () => {
    const { unmount } = await renderPage({ page: "abc" });

    expect(mockList).toHaveBeenCalledTimes(1);
    expect((mockList.mock.calls[0] as unknown as [unknown, unknown, unknown, number])[3]).toBe(1);
    unmount();
  });

  it("越界页码重查末页：page=999 + total=25 → 末页 2/2", async () => {
    mockList.mockResolvedValue({ items: [ALERT_ITEM], total: 25 } as never);
    const { container, unmount } = await renderPage({ page: "999" });

    expect(mockList).toHaveBeenCalledTimes(2);
    expect((mockList.mock.calls[0] as unknown as [unknown, unknown, unknown, number])[3]).toBe(999);
    expect((mockList.mock.calls[1] as unknown as [unknown, unknown, unknown, number])[3]).toBe(2);
    expect(container.textContent).toContain("2 / 2");
    unmount();
  });

  it("第 1 页分页控件：上一页不可导航，下一页指向 page=2", async () => {
    mockList.mockResolvedValue({ items: [ALERT_ITEM], total: 100 } as never);
    const { container, unmount } = await renderPage();

    const prev = container.querySelector("[aria-label='Go to previous page']");
    const next = container.querySelector("[aria-label='Go to next page']");
    expect(prev?.getAttribute("href")).toBeNull();
    expect(prev?.getAttribute("aria-disabled")).toBe("true");
    expect(prev?.className).toContain("pointer-events-none");
    expect(next?.getAttribute("href")).toBe("/zh-CN/announcements?page=2");
    expect(container.textContent).toContain("1 / 5");
    unmount();
  });

  it("第 3 页分页控件：上一页指向 page=2", async () => {
    mockList.mockResolvedValue({ items: [ALERT_ITEM], total: 100 } as never);
    const { container, unmount } = await renderPage({ page: "3" });

    const prev = container.querySelector("[aria-label='Go to previous page']");
    expect(prev?.getAttribute("href")).toBe("/zh-CN/announcements?page=2");
    expect(container.textContent).toContain("3 / 5");
    unmount();
  });

  it("generateMetadata 输出字典标题与描述（合法 locale）", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });
    expect(metadata.title).toBe(enDict.title);
    expect(metadata.description).toBe(enDict.description);
  });

  it("generateMetadata 对非法 locale 回落默认语言 zh-CN", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "fr" }) });
    expect(metadata.title).toBe(zhDict.title);
    expect(metadata.description).toBe(zhDict.description);
  });
});
