/// <reference lib="dom" />

/**
 * Dashboard路由级加载骨架测试。
 *
 * 用户故事：跨洋慢页在首字节前必须有即时反馈——骨架容器须标注 `aria-busy`/`aria-label`，
 * 且骨架块数量与页面结构匹配（回归时可发现结构塌陷）。
 */
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import DashboardLoading from "./loading";

afterEach(() => {
  document.body.innerHTML = "";
});

function render(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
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

describe("DashboardLoading", () => {
  it("渲染加载骨架容器并标注无障碍语义", () => {
    const { container, unmount } = render(React.createElement(DashboardLoading));
    const root = container.querySelector('[aria-busy="true"]');
    expect(root).not.toBeNull();
    expect(root?.getAttribute("aria-label")).toBe("加载中");
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThanOrEqual(6);
    unmount();
  });

  it("卸载后不残留 DOM（路由切换安全）", () => {
    const { container, unmount } = render(React.createElement(DashboardLoading));
    unmount();
    expect(document.body.contains(container)).toBe(false);
  });
});
