/// <reference lib="dom" />

/**
 * Select（radix-ui）：Root 用 open 强制展开，Trigger 就地渲染，
 * Content/Item 经 Portal 渲染到 document.body。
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./select";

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

describe("Select（选择器组件）", () => {
  it("open 且选中 value 时渲染 Trigger 内容与选项列表", () => {
    const { container, unmount } = renderComponent(
      <Select open value="a" onValueChange={() => {}}>
        <SelectTrigger>
          <SelectValue placeholder="请选择" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>分组</SelectLabel>
          </SelectGroup>
          <SelectItem value="a">选项A</SelectItem>
          <SelectItem value="b">选项B</SelectItem>
          <SelectSeparator />
        </SelectContent>
      </Select>,
    );
    expect(container.querySelector("[data-slot='select-trigger']")).not.toBeNull();
    // SelectValue 展示选中项文本
    expect(container.querySelector("[data-slot='select-value']")?.textContent).toContain("选项A");
    expect(document.body.querySelector("[data-slot='select-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='select-label']")?.textContent).toContain("分组");
    const items = document.body.querySelectorAll("[data-slot='select-item']");
    expect(items.length).toBe(2);
    expect(items[0]?.textContent).toContain("选项A");
    expect(document.body.querySelector("[data-slot='select-separator']")).not.toBeNull();
    unmount();
  });

  it("未选中时 Trigger 显示 placeholder", () => {
    const { container, unmount } = renderComponent(
      <Select>
        <SelectTrigger>
          <SelectValue placeholder="请选择" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">选项A</SelectItem>
        </SelectContent>
      </Select>,
    );
    // radix 在展示 placeholder 时在 Trigger 上设置 data-placeholder=""
    expect(container.querySelector("[data-slot='select-trigger']")?.getAttribute("data-placeholder")).toBe("");
    expect(container.querySelector("[data-slot='select-value']")?.textContent).toContain("请选择");
    unmount();
  });

  it("未 open 时不渲染 content", () => {
    const { unmount } = renderComponent(
      <Select>
        <SelectTrigger>
          <SelectValue placeholder="请选择" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">选项A</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(document.body.querySelector("[data-slot='select-content']")).toBeNull();
    unmount();
  });
});
