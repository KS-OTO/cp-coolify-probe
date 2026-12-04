/// <reference lib="dom" />

/**
 * Tabs（radix-ui）：就地渲染（无 portal），defaultValue 控制激活项，
 * 未激活的 TabsContent 不渲染。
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

import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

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

describe("Tabs（标签页组件）", () => {
  it("defaultValue 激活对应内容，未激活内容不渲染", () => {
    const { container, unmount } = renderComponent(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">标签A</TabsTrigger>
          <TabsTrigger value="b">标签B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">内容A</TabsContent>
        <TabsContent value="b">内容B</TabsContent>
      </Tabs>,
    );
    expect(container.querySelector("[data-slot='tabs']")?.getAttribute("data-orientation")).toBe("horizontal");
    expect(container.querySelector("[data-slot='tabs-list']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='tabs-trigger']").length).toBe(2);
    const contents = container.querySelectorAll("[data-slot='tabs-content']");
    // radix 两个 Content 都挂载，未激活的带 hidden 属性
    expect(contents.length).toBe(2);
    expect(contents[0]?.textContent).toContain("内容A");
    expect(contents[0]?.hasAttribute("hidden")).toBe(false);
    // 未激活 Content 挂载但带 hidden 且不渲染 children
    expect(contents[1]?.hasAttribute("hidden")).toBe(true);
    expect(contents[1]?.textContent).toBe("");
    unmount();
  });

  it("orientation=vertical 反映 data-orientation", () => {
    const { container, unmount } = renderComponent(
      <Tabs orientation="vertical" defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">标签A</TabsTrigger>
        </TabsList>
        <TabsContent value="a">内容A</TabsContent>
      </Tabs>,
    );
    expect(container.querySelector("[data-slot='tabs']")?.getAttribute("data-orientation")).toBe("vertical");
    unmount();
  });

  it("TabsList variant=line 反映 data-variant", () => {
    const { container, unmount } = renderComponent(
      <Tabs defaultValue="a">
        <TabsList variant="line">
          <TabsTrigger value="a">标签A</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    expect(container.querySelector("[data-slot='tabs-list']")?.getAttribute("data-variant")).toBe("line");
    unmount();
  });
});
