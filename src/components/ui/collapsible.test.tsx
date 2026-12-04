/// <reference lib="dom" />

/**
 * Collapsible 组件测试（shadcn CLI 安装的 radix 封装）。
 *
 * - 默认渲染 content（未折叠）
 * - 受控 open 时隐藏/显示 content
 */
import { afterEach, describe, expect, it } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";

afterEach(() => {
  document.body.innerHTML = "";
});

function renderCollapsible(open: boolean, content: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        Collapsible,
        { open, className: "group/collapsible" },
        React.createElement(CollapsibleTrigger, null, "Toggle"),
        React.createElement(CollapsibleContent, null, content),
      ),
    );
  });
  return { container, unmount: () => act(() => root.unmount()) };
}

describe("Collapsible", () => {
  it("open=true 时渲染 content", () => {
    const { container, unmount } = renderCollapsible(
      true,
      React.createElement("div", { "data-testid": "body" }, "内容"),
    );
    expect(container.querySelector('[data-testid="body"]')).not.toBeNull();
    expect(container.textContent).toContain("Toggle");
    unmount();
  });

  it("open=false 时不渲染 content", () => {
    const { container, unmount } = renderCollapsible(
      false,
      React.createElement("div", { "data-testid": "body" }, "内容"),
    );
    expect(container.querySelector('[data-testid="body"]')).toBeNull();
    unmount();
  });
});
