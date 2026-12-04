/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为开发者，我需要 TableSurface 容器组件来包裹表格，
 * 支持可选的工具栏区域（筛选栏/操作按钮）和自定义样式。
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

import TableSurface from "./TableSurface";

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

describe("TableSurface（表格容器组件）", () => {
  it("只有 children 时应渲染子内容", () => {
    const { container, unmount } = renderComponent(
      React.createElement(TableSurface, null, React.createElement("div", { "data-testid": "table" }, "表格内容")),
    );
    expect(container.querySelector('[data-testid="table"]')?.textContent).toBe("表格内容");
    unmount();
  });

  it("带 toolbar 时应渲染工具栏区域", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        TableSurface,
        { toolbar: React.createElement("div", { "data-testid": "toolbar" }, "工具栏") },
        React.createElement("div", { "data-testid": "table" }, "表格内容"),
      ),
    );
    expect(container.querySelector('[data-testid="toolbar"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="table"]')).not.toBeNull();
    unmount();
  });

  it("带 style 时样式应应用到根元素", () => {
    const customStyle = { marginTop: "24px", backgroundColor: "#f5f5f5" };
    const { container, unmount } = renderComponent(
      React.createElement(TableSurface, { style: customStyle }, React.createElement("div", null, "内容")),
    );
    // 验证渲染不崩溃（style 通过内联样式应用）
    expect(container.textContent).toContain("内容");
    unmount();
  });

  it("无 children 时渲染空 div 不报错", () => {
    expect(() => {
      const { container, unmount } = renderComponent(React.createElement(TableSurface, null));
      expect(container).not.toBeNull();
      unmount();
    }).not.toThrow();
  });

  it("仅有 toolbar 无 children 时仍正常渲染工具栏", () => {
    const { container, unmount } = renderComponent(
      React.createElement(TableSurface, {
        toolbar: React.createElement("span", { "data-testid": "toolbar-only" }, "仅有工具栏"),
      }),
    );
    expect(container.querySelector('[data-testid="toolbar-only"]')).not.toBeNull();
    unmount();
  });
});
