/// <reference lib="dom" />

/**
 * Popover（radix-ui）：Root 用 open 强制展开，Content/Title/Description
 * 经 Portal 渲染到 document.body，故用 document.body 断言 data-slot。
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

import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "./popover";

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

describe("Popover（弹出层组件）", () => {
  it("open 时渲染 Content/Title/Description", () => {
    const { unmount } = renderComponent(
      <Popover open>
        <PopoverTrigger>打开</PopoverTrigger>
        <PopoverContent>
          <PopoverTitle>标题</PopoverTitle>
          <PopoverDescription>描述</PopoverDescription>
        </PopoverContent>
      </Popover>,
    );
    expect(document.body.querySelector("[data-slot='popover-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='popover-title']")?.textContent).toContain("标题");
    expect(document.body.querySelector("[data-slot='popover-description']")?.textContent).toContain("描述");
    unmount();
  });

  it("未 open 时不渲染 content", () => {
    const { unmount } = renderComponent(
      <Popover>
        <PopoverTrigger>打开</PopoverTrigger>
        <PopoverContent>
          <PopoverTitle>标题</PopoverTitle>
        </PopoverContent>
      </Popover>,
    );
    expect(document.body.querySelector("[data-slot='popover-content']")).toBeNull();
    unmount();
  });

  it("PopoverAnchor 作为定位锚点渲染", () => {
    const { container, unmount } = renderComponent(
      <Popover open>
        <PopoverAnchor>
          <span data-testid="anchor-child">锚点</span>
        </PopoverAnchor>
        <PopoverContent>内容</PopoverContent>
      </Popover>,
    );
    expect(container.querySelector("[data-slot='popover-anchor']")).not.toBeNull();
    expect(container.querySelector("[data-testid='anchor-child']")?.textContent).toBe("锚点");
    unmount();
  });

  it("PopoverHeader 承载标题与描述并合并 className", () => {
    const { unmount } = renderComponent(
      <Popover open>
        <PopoverTrigger>打开</PopoverTrigger>
        <PopoverContent>
          <PopoverHeader className="custom-header">
            <PopoverTitle>标题</PopoverTitle>
            <PopoverDescription>描述</PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>,
    );
    const header = document.body.querySelector("[data-slot='popover-header']");
    expect(header).not.toBeNull();
    expect(header!.className).toContain("custom-header");
    expect(header!.textContent).toContain("标题");
    unmount();
  });
});
