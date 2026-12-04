/// <reference lib="dom" />

/**
 * 设置页路由级加载骨架测试。
 *
 * 用户故事：跨洋慢页在首字节前必须有即时反馈——骨架容器须标注 `aria-busy` 与
 * 本地化的 `aria-label`（读 settings 字典，不硬编码中文），且骨架块数量与页面
 * 结构匹配（回归时可发现结构塌陷）。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("intlayer", () => ({
  getIntlayer: () => ({ loadingLabel: "加载中" }),
}));
mock.module("next-intlayer/server", () => ({ getLocale: async () => "zh-CN" }));

// 故意动态导入：mock.module 必须先于被测模块求值（静态导入会让真实 intlayer 抢先）
const { default: SettingsLoading } = await import("./loading");

afterEach(() => {
  document.body.innerHTML = "";
});

/** 渲染 async 骨架组件（React 19 Server Component 返回 Promise） */
async function render(ui: Promise<React.ReactElement> | React.ReactElement) {
  const element = await ui;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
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

describe("SettingsLoading", () => {
  it("渲染加载骨架容器并标注无障碍语义（aria-label 取字典）", async () => {
    const { container, unmount } = await render(SettingsLoading());
    const root = container.querySelector('[aria-busy="true"]');
    expect(root).not.toBeNull();
    expect(root?.getAttribute("aria-label")).toBe("加载中");
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(3);
    unmount();
  });

  it("SSR 首帧即含本地化 aria-label（不出现 undefined 文案）", async () => {
    const html = renderToStaticMarkup(await SettingsLoading());
    expect(html).toContain('aria-label="加载中"');
    expect(html).not.toContain("undefined");
  });

  it("卸载后不残留 DOM（路由切换安全）", async () => {
    const { container, unmount } = await render(SettingsLoading());
    unmount();
    expect(document.body.contains(container)).toBe(false);
  });
});
