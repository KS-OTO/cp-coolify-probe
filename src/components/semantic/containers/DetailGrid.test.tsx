/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为开发者，我需要 DetailGrid 组件来以等分网格布局展示详情信息卡片，
 * 支持 columns=1（单列）和 columns=2（双列）两种模式，
 * 子元素能按传入顺序自动排列。
 */
import { describe, it, expect } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import DetailGrid from "./DetailGrid";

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
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("DetailGrid（详情页网格容器）", () => {
  it("默认 columns=2 时应渲染 2 个 Col", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        DetailGrid,
        null,
        React.createElement("div", { key: "a" }, "卡片A"),
        React.createElement("div", { key: "b" }, "卡片B"),
      ),
    );
    expect(container.querySelectorAll(".grid > *").length).toBe(2);
    unmount();
  });

  it("columns=1 时容器应为单列 grid", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        DetailGrid,
        { columns: 1 },
        React.createElement("div", { key: "a" }, "A"),
        React.createElement("div", { key: "b" }, "B"),
      ),
    );
    const grid = container.querySelector(".grid");
    expect(grid).not.toBeNull();
    expect(grid?.className).toContain("grid-cols-1");
    expect(container.querySelectorAll(".grid > *").length).toBe(2);
    unmount();
  });

  it("columns=2 时容器应为双列 grid（响应式）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        DetailGrid,
        { columns: 2 },
        React.createElement("div", { key: "a" }, "A"),
        React.createElement("div", { key: "b" }, "B"),
      ),
    );
    const grid = container.querySelector(".grid");
    expect(grid?.className).toContain("sm:grid-cols-2");
    expect(container.querySelectorAll(".grid > *").length).toBe(2);
    unmount();
  });

  it("单个子元素也能正常渲染", () => {
    const { container, unmount } = renderComponent(
      React.createElement(DetailGrid, null, React.createElement("div", { key: "only" }, "唯一卡片")),
    );
    expect(container.querySelectorAll(".grid > *").length).toBe(1);
    expect(container.textContent).toContain("唯一卡片");
    unmount();
  });

  it("奇数个子元素也能正常渲染", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        DetailGrid,
        null,
        React.createElement("div", { key: "1" }, "A"),
        React.createElement("div", { key: "2" }, "B"),
        React.createElement("div", { key: "3" }, "C"),
      ),
    );
    expect(container.querySelectorAll(".grid > *").length).toBe(3);
    unmount();
  });

  it("子元素渲染顺序应与传入顺序一致", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        DetailGrid,
        null,
        React.createElement("div", { key: "first" }, "第一个"),
        React.createElement("div", { key: "second" }, "第二个"),
      ),
    );
    const cols = container.querySelectorAll(".grid > *");
    expect(cols[0]!.textContent).toBe("第一个");
    expect(cols[1]!.textContent).toBe("第二个");
    unmount();
  });
});
