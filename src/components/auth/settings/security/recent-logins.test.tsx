/// <reference lib="dom" />

/**
 * 最近登录自助视图（A-70）测试。
 *
 * 用户故事：作为已登录用户，在「安全」设置里能看到自己最近 10 次登录记录
 * （时间 / 浏览器 / 操作系统 / IP / 结果），用于自查异常登录。
 *
 * 越权防线断言：
 * - 组件不接收任何 props（`RecentLogins.length === 0`），userId 一律取自
 *   `getCachedSession()`，`listLoginLogs` 只可能收到本人 id
 * - 未登录直接返回 null，且不发起查询
 * - 查询抛错降级为失败态文案（不冒泡到路由）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { renderToStaticMarkup } from "react-dom/server";

const RECENT_LOGIN_TEXTS: Record<string, string> = {
  recentLoginsTitle: "最近登录",
  recentLoginsEmpty: "暂无登录记录",
  recentLoginsFailed: "登录记录暂时无法加载",
  recentLoginsUnknownDevice: "未知设备",
  recentLoginsResultSuccess: "登录成功",
  recentLoginsResultFailed: "登录失败",
};

const mockGetCachedSession = mock(async () => ({
  user: { id: "u1", timezone: "Asia/Shanghai" },
}));
const mockListLoginLogs = mock(async () => ({ items: [], total: 0 }));

mock.module("@/lib/auth/cached-session", () => ({
  getCachedSession: mockGetCachedSession,
}));
mock.module("@/data/audit-logs", () => ({ listLoginLogs: mockListLoginLogs }));
mock.module("intlayer", () => ({ getIntlayer: () => RECENT_LOGIN_TEXTS }));
mock.module("next-intlayer/server", () => ({ getLocale: async () => "zh-CN" }));

// 故意动态导入：mock.module 必须先于被测模块求值——静态导入会让真实
// @/data/audit-logs 抢先加载并连带建立 DB 连接
const { RecentLogins } = await import("./recent-logins");

/** 渲染组件（async Server Component → 先 await 再静态渲染；null 视为空输出） */
async function renderRecentLogins(): Promise<string> {
  const element = await RecentLogins();
  return element === null ? "" : renderToStaticMarkup(element);
}

/** 生成 n 条登录记录（首条为失败，其余成功；UA 为 Chrome/Windows） */
function makeLogs(count: number) {
  return Array.from({ length: count }, (_unused, index) => ({
    id: `log-${index.toString()}`,
    userId: "u1",
    email: "a@b.c",
    ip: `10.0.0.${index.toString()}`,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    result: index === 0 ? "error" : "success",
    failReason: index === 0 ? "bad_password" : null,
    createdAt: new Date(Date.UTC(2026, 9, 30, 6, 3, 5)),
  }));
}

beforeEach(() => {
  mockGetCachedSession.mockReset();
  mockGetCachedSession.mockResolvedValue({
    user: { id: "u1", timezone: "Asia/Shanghai" },
  });
  mockListLoginLogs.mockReset();
  mockListLoginLogs.mockResolvedValue({ items: [], total: 0 });
});

describe("RecentLogins（A-70 最近登录自助视图）", () => {
  it("不接收 props：查询 userId 只能来自会话（越权防线）", async () => {
    expect(RecentLogins.length).toBe(0);
    await renderRecentLogins();
    expect(mockListLoginLogs).toHaveBeenCalledWith({
      page: 1,
      pageSize: 10,
      userId: "u1",
    });
  });

  it("未登录返回 null 且不发起查询", async () => {
    mockGetCachedSession.mockResolvedValue(null);
    expect(await RecentLogins()).toBeNull();
    expect(await renderRecentLogins()).toBe("");
    expect(mockListLoginLogs).not.toHaveBeenCalled();
  });

  it("空记录渲染字典空态", async () => {
    const html = await renderRecentLogins();
    expect(html).toContain("最近登录");
    expect(html).toContain("暂无登录记录");
  });

  it("查询抛错降级为失败态文案（不冒泡、不外泄错误详情）", async () => {
    mockListLoginLogs.mockRejectedValue(new Error("db down"));
    const html = await renderRecentLogins();
    expect(html).toContain("最近登录");
    expect(html).toContain("登录记录暂时无法加载");
    expect(html).not.toContain("db down");
  });

  it("渲染最近 10 条记录，含浏览器/系统/IP/时间/结果摘要", async () => {
    mockListLoginLogs.mockResolvedValue({ items: makeLogs(10), total: 42 });
    const html = await renderRecentLogins();
    expect(html.split('data-slot="item"').length - 1).toBe(10);
    expect(html).toContain("Chrome");
    expect(html).toContain("Windows");
    expect(html).toContain("10.0.0.1");
    expect(html).toContain("14:03:05");
    expect(html).toContain("登录成功");
    expect(html).toContain("登录失败");
  });

  it("缺失字段回退占位（无 UA → 未知设备；无 IP → -）", async () => {
    mockListLoginLogs.mockResolvedValue({
      items: [
        {
          id: "log-1",
          userId: "u1",
          email: null,
          ip: null,
          userAgent: null,
          result: "success",
          failReason: null,
          createdAt: new Date(Date.UTC(2026, 9, 30, 6, 3, 5)),
        },
      ],
      total: 1,
    });
    const html = await renderRecentLogins();
    expect(html).toContain("未知设备");
    expect(html).toContain("-");
    expect(html).not.toContain(">null<");
  });

  it("会话缺 timezone 字段时按运行环境时区渲染（不炸卡片）", async () => {
    mockGetCachedSession.mockResolvedValue({ user: { id: "u1" } });
    mockListLoginLogs.mockResolvedValue({ items: makeLogs(1), total: 1 });
    const html = await renderRecentLogins();
    expect(html).toContain("Chrome");
    expect(html).not.toContain("登录记录暂时无法加载");
  });

  it("移动端 UA 同样成行（图标分支不抛错）", async () => {
    mockListLoginLogs.mockResolvedValue({
      items: [
        {
          ...makeLogs(1)[0]!,
          userAgent:
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
        },
      ],
      total: 1,
    });
    const html = await renderRecentLogins();
    expect(html).toContain("Safari");
    expect(html).toContain("iOS");
  });

  it("非法时区不炸卡片（回退运行环境默认时区）", async () => {
    mockGetCachedSession.mockResolvedValue({
      user: { id: "u1", timezone: "Not/AZone" },
    });
    mockListLoginLogs.mockResolvedValue({ items: makeLogs(1), total: 1 });
    const html = await renderRecentLogins();
    expect(html).toContain("Chrome");
    expect(html).not.toContain("登录记录暂时无法加载");
  });

  it("UA 无法解析时回退原始字符串（不丢信息）", async () => {
    mockListLoginLogs.mockResolvedValue({
      items: [{ ...makeLogs(1)[0]!, userAgent: "CustomCLI/1.0" }],
      total: 1,
    });
    const html = await renderRecentLogins();
    expect(html).toContain("CustomCLI/1.0");
  });
});
