/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为访问者，我需要公共页面底部显示版权信息，确认平台的合法性。
 */
import { afterEach, describe, it, expect, mock } from "bun:test";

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

// next-intlayer 桩：返回真实 layout 字典的 zh-CN 内容（单一来源，断言真实文案）
mock.module("next-intlayer", () => {
  const layoutContent = require("@/app/[locale]/layout.content").default;
  const zhCN = layoutContent.content.translation["zh-CN"];
  return {
    useIntlayer: (key: string) => (key === "layout" ? zhCN : {}),
  };
});

import PublicFooter from "./PublicFooter";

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

describe("PublicFooter（公共页脚组件）", () => {
  it("应渲染而不崩溃", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicFooter));
    expect(container.querySelector("footer")).not.toBeNull();
    unmount();
  });

  it("应渲染字典驱动的版权文案（含年份插值）", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicFooter));
    expect(container.textContent).toContain("Open Template ©");
    expect(container.textContent).toContain("MIT License");
    unmount();
  });

  it("应包含当前年份", () => {
    const { container, unmount } = renderComponent(React.createElement(PublicFooter));
    const year = String(new Date().getFullYear());
    expect(container.textContent).toContain(year);
    unmount();
  });
});
