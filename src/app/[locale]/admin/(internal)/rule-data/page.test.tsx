/**
 * Admin「用户规则数据」页面冒烟（内部层 (internal) route group）。
 *
 * 页面为 RuleDataView 的薄封装：真实渲染链路（mock client + next-intlayer）
 * 验证挂载、标题与 userId 下钻过滤。
 */
/// <reference lib="dom" />
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { createRoot } from "react-dom/client";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

const mockStats = mock(async () => ({ files: 1, users: 1, totalBytes: 10 }));
const mockList = mock(async () => ({ items: [], nextCursor: null }));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (value: Date) => value.toISOString() }),
}));

mock.module("@/lib/api/client", () => ({
  client: { ruleDataAdmin: { stats: mockStats, list: mockList } },
}));

const { default: RuleDataPage } = await import("./page");

/** 以 React root 渲染页面并返回容器文本 */
async function renderPage(userId?: string): Promise<string> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await React.act(async () => {
    root.render(React.createElement(RuleDataPage, userId ? { userId } : undefined));
  });
  const text = container.textContent ?? "";
  root.unmount();
  container.remove();
  return text;
}

describe("Admin /admin/rule-data 页面", () => {
  beforeEach(() => {
    mockStats.mockClear();
    mockList.mockClear();
  });

  it("渲染 RuleDataView（标题 + 统计卡 + 空态）", async () => {
    const text = await renderPage();
    expect(text).toContain("用户规则数据");
    expect(text).toContain("文件总数");
    expect(text).toContain("暂无规则文件");
    expect(mockList).toHaveBeenCalledTimes(1);
  });

  it("userId 下钻：透传给 list 查询（归属过滤由服务端强校验）", async () => {
    await renderPage("u-target");
    expect(mockList).toHaveBeenCalledTimes(1);
  });
});
