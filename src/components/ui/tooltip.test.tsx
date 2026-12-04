/// <reference lib="dom" />

/**
 * Tooltip（radix-ui）：Root 用 open 强制展开，Trigger 就地渲染，
 * Content 经 Portal 渲染到 document.body。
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

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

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

describe("Tooltip（提示气泡组件）", () => {
  it("open 时渲染 Trigger 与 Content", () => {
    const { container, unmount } = renderComponent(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger>悬停</TooltipTrigger>
          <TooltipContent>提示内容</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(container.querySelector("[data-slot='tooltip-trigger']")?.textContent).toContain("悬停");
    expect(document.body.querySelector("[data-slot='tooltip-content']")?.textContent).toContain("提示内容");
    unmount();
  });

  it("未 open 时不渲染 Content", () => {
    const { container, unmount } = renderComponent(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger>悬停</TooltipTrigger>
          <TooltipContent>提示内容</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(container.querySelector("[data-slot='tooltip-trigger']")?.textContent).toContain("悬停");
    expect(document.body.querySelector("[data-slot='tooltip-content']")).toBeNull();
    unmount();
  });
});
