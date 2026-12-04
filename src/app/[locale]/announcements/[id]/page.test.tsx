/// <reference lib="dom" />

/**
 * 用户故事：
 * US-12（阅读公告详情，alert / 富文本双形态）：作为访客打开 /<locale>/announcements/[id]
 * 时，alert 形态以 Alert（可带变体）渲染，rich 形态经服务端再净化后富文本渲染，
 * 并展示发布时间（字典模板替换）；公告不存在或非展示中时 404（不泄露草稿）。
 * US-17（角色可见性）：匿名以 roles=null 查询，登录用户按会话角色过滤。
 * SEO：generateMetadata 标题 = 「公告标题 - 字典标题」，无公告时回落通用标题。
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

const dictModule = require("../page.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const zhDict = dictModule.default.content.translation["zh-CN"];

mock.module("server-only", () => ({}));

mock.module("intlayer", () => ({
  getIntlayer: (key: string, locale: string) => {
    if (key !== "announcements") return {};
    return locale === "en" ? dictModule.default.content.translation.en : zhDict;
  },
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

const mockNotFound = mock(() => {
  // 模拟 next/navigation 真实行为：notFound() 抛哨兵中断渲染
  throw new Error("NEXT_NOT_FOUND");
});
mock.module("next/navigation", () => ({ notFound: mockNotFound }));

const mockGet = mock(async () => null as unknown);
mock.module("@/data/content", () => ({ getPublicAnnouncement: mockGet }));

let mockSession: unknown = null;
mock.module("@/lib/auth/cached-session", () => ({
  getCachedSession: mock(async () => mockSession),
}));

mock.module("@/components/layout/PublicLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-slot="public-layout">{children}</div>,
}));

mock.module("@/components/content/alert-notice", () => ({
  AlertNotice: ({ title, content, variant }: { title: string; content: string; variant?: string }) => (
    <div data-slot="alert-notice" data-variant={variant}>
      {title}|{content}
    </div>
  ),
}));

mock.module("@/components/content/rich-text-viewer", () => ({
  RichTextViewer: ({ content }: { content: string }) => (
    <div data-slot="rich-text-viewer" dangerouslySetInnerHTML={{ __html: content }} />
  ),
}));

const { default: AnnouncementDetailPage, generateMetadata } = await import("./page");

const ALERT_ANN = {
  id: "a1",
  title: "系统维护通知",
  contentType: "alert",
  alertVariant: "warning",
  content: "今晚 22:00 维护",
  isPinned: false,
  createdAt: "2026-08-01T00:00:00.000Z",
};
const PLAIN_ALERT_ANN = { ...ALERT_ANN, id: "a2", alertVariant: null };
const RICH_ANN = {
  id: "a3",
  title: "版本更新说明",
  contentType: "rich",
  alertVariant: null,
  content: '<p>新版本</p><script>alert(1)</script><a href="https://ok.example.com">链接</a>',
  isPinned: false,
  createdAt: "2026-07-15T00:00:00.000Z",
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

async function renderPage(id: string, locale = "zh-CN") {
  const tree = await AnnouncementDetailPage({ params: Promise.resolve({ locale, id }) });
  return renderComponent(tree);
}

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockResolvedValue(null as unknown);
  mockNotFound.mockClear();
  mockSession = null;
});

describe("公开公告详情页（US-12 双形态阅读 / US-17 角色可见性）", () => {
  it("alert 形态按变体渲染，并展示发布时间模板替换结果", async () => {
    mockGet.mockResolvedValue(ALERT_ANN as unknown);
    const { container, unmount } = await renderPage("a1");

    const alert = container.querySelector("[data-slot='alert-notice']");
    expect(alert?.getAttribute("data-variant")).toBe("warning");
    expect(container.textContent).toContain("系统维护通知");
    expect(container.textContent).toContain("今晚 22:00 维护");
    // publishedAt 模板中的 {date} 被 Intl medium 格式化的时间替换
    expect(container.textContent).not.toContain("{date}");
    expect(container.textContent).toContain("2026");
    expect(container.querySelector("[data-slot='rich-text-viewer']")).toBeNull();
    unmount();
  });

  it("alert 变体缺省时回落 info", async () => {
    mockGet.mockResolvedValue(PLAIN_ALERT_ANN as unknown);
    const { container, unmount } = await renderPage("a2");

    expect(container.querySelector("[data-slot='alert-notice']")?.getAttribute("data-variant")).toBe("info");
    unmount();
  });

  it("rich 形态经服务端再净化后渲染（脚本剥离，合法标签保留）", async () => {
    mockGet.mockResolvedValue(RICH_ANN as unknown);
    const { container, unmount } = await renderPage("a3");

    const viewer = container.querySelector("[data-slot='rich-text-viewer']");
    expect(viewer).not.toBeNull();
    expect(viewer?.innerHTML).toContain("<p>新版本</p>");
    expect(viewer?.innerHTML).toContain("https://ok.example.com");
    expect(viewer?.innerHTML).not.toContain("<script");
    expect(container.querySelector("[data-slot='alert-notice']")).toBeNull();
    unmount();
  });

  it("匿名访客以 roles=null 查询，返回链接指向本地化公告列表", async () => {
    mockGet.mockResolvedValue(ALERT_ANN as unknown);
    const { container, unmount } = await renderPage("a1", "en");

    expect(mockGet).toHaveBeenCalledTimes(1);
    const [id, channel, roles] = mockGet.mock.calls[0] as unknown as [string, string, string[] | null];
    expect(id).toBe("a1");
    expect(channel).toBe("web");
    expect(roles).toBeNull();
    const links = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("/en/announcements");
    expect(container.textContent).toContain(dictModule.default.content.translation.en.back);
    unmount();
  });

  it("登录用户按会话角色查询；无 role 字段时以空角色数组查询", async () => {
    mockSession = { user: { id: "u1", role: "admin" } };
    mockGet.mockResolvedValue(ALERT_ANN as unknown);
    const first = await renderPage("a1");
    expect((mockGet.mock.calls[0] as unknown as [unknown, unknown, string[] | null])[2]).toEqual(["admin"]);
    first.unmount();

    mockSession = { user: { id: "u2", name: "无角色用户" } };
    const second = await renderPage("a2");
    expect((mockGet.mock.calls[1] as unknown as [unknown, unknown, string[] | null])[2]).toEqual([]);
    second.unmount();
  });

  it("公告不存在或非展示中时 404（不渲染内容）", async () => {
    mockGet.mockResolvedValue(null as unknown);
    await expect(renderPage("missing")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it("同一 locale 连续渲染复用日期格式器缓存（首次构建、再次命中）", async () => {
    mockGet.mockResolvedValue(ALERT_ANN as unknown);
    const first = await renderPage("a1");
    const second = await renderPage("a2");

    expect(first.container.textContent).toContain("2026");
    expect(second.container.textContent).toContain("2026");
    expect(first.container.textContent).toContain(
      new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(ALERT_ANN.createdAt)),
    );
    first.unmount();
    second.unmount();
  });

  it("generateMetadata：标题 = 公告标题 - 字典标题，描述取字典", async () => {
    mockSession = { user: { id: "u1", role: "admin" } };
    mockGet.mockResolvedValue(RICH_ANN as unknown);
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "zh-CN", id: "a3" }) });

    expect(metadata.title).toBe(`版本更新说明 - ${zhDict.title}`);
    expect(metadata.description).toBe(zhDict.description);
    // 元数据查询同样按会话角色过滤（与页面 SSR 一致）
    expect((mockGet.mock.calls[0] as unknown as [unknown, unknown, string[] | null])[2]).toEqual(["admin"]);
  });

  it("generateMetadata：公告不可见时回落通用标题；非法 locale 回落默认语言", async () => {
    mockGet.mockResolvedValue(null as unknown);
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "fr", id: "x" }) });

    expect(metadata).toEqual({ title: "Announcement" });
    expect((mockGet.mock.calls[0] as unknown as [string, string, string[] | null])[0]).toBe("x");
  });
});
