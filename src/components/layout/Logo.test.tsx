/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为用户，我需要看到应用的 Logo 标识来识别当前平台。
 * Logo 组件应支持暗黑/明亮主题切换和侧边栏折叠状态下的紧凑显示。
 */
import { afterEach, describe, it, expect } from "bun:test";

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

import Logo from "./Logo";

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

describe("Logo（品牌 Logo 组件）", () => {
  it("应渲染而不崩溃", () => {
    const { container, unmount } = renderComponent(React.createElement(Logo));
    expect(container).not.toBeNull();
    unmount();
  });

  it("应渲染一个可识别的文本标识", () => {
    const { container, unmount } = renderComponent(React.createElement(Logo));
    expect(container.textContent).toBeTruthy();
    unmount();
  });

  it("展开状态下应显示完整品牌名", () => {
    const { container, unmount } = renderComponent(React.createElement(Logo, { collapsed: false }));
    expect(container.textContent!.length).toBeGreaterThan(1);
    unmount();
  });

  it("折叠状态下应显示紧凑图标且不含品牌名", () => {
    const { container, unmount } = renderComponent(React.createElement(Logo, { collapsed: true, brandName: "Test" }));
    // 折叠时只显示图标，不显示品牌名文字
    expect(container.textContent).not.toContain("Test");
    unmount();
  });

  it("应接受自定义品牌名", () => {
    const { container, unmount } = renderComponent(React.createElement(Logo, { brandName: "MyApp" }));
    expect(container.textContent).toContain("MyApp");
    unmount();
  });
});
