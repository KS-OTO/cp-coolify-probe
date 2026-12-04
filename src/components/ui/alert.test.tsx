/// <reference lib="dom" />

/**
 * alert：纯 HTML 组件（无 radix/portal），data-slot 断言。
 */
import { describe, it, expect } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Alert, AlertDescription, AlertTitle } from "./alert";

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

describe("Alert（提示框组件）", () => {
  it("默认 variant 渲染 role=alert 容器、标题与描述", () => {
    const { container, unmount } = renderComponent(
      <Alert>
        <AlertTitle>警告</AlertTitle>
        <AlertDescription>详情</AlertDescription>
      </Alert>,
    );
    expect(container.querySelector("[data-slot='alert']")?.getAttribute("role")).toBe("alert");
    expect(container.querySelector("[data-slot='alert-title']")?.textContent).toContain("警告");
    expect(container.querySelector("[data-slot='alert-description']")?.textContent).toContain("详情");
    unmount();
  });

  it("destructive variant 应用 destructive 配色类", () => {
    const { container, unmount } = renderComponent(<Alert variant="destructive">危险</Alert>);
    const el = container.querySelector("[data-slot='alert']");
    expect(el?.getAttribute("class")).toContain("text-destructive");
    expect(el?.getAttribute("class")).not.toContain("text-card-foreground");
    unmount();
  });

  it("自定义 className 合并进根节点", () => {
    const { container, unmount } = renderComponent(<Alert className="custom-alert">内容</Alert>);
    expect(container.querySelector("[data-slot='alert']")?.getAttribute("class")).toContain("custom-alert");
    unmount();
  });
});
