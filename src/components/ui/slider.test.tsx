/// <reference lib="dom" />

/**
 * Slider（radix-ui）：无需 open，就地渲染 Track/Range/Thumb；
 * defaultValue 决定 Thumb 数量，断言 data-slot。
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

import { Slider } from "./slider";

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

describe("Slider（滑块组件）", () => {
  it("defaultValue=[25] 渲染一个 Thumb", () => {
    const { container, unmount } = renderComponent(<Slider defaultValue={[25]} min={0} max={100} />);
    expect(container.querySelector("[data-slot='slider']")).not.toBeNull();
    expect(container.querySelector("[data-slot='slider-track']")).not.toBeNull();
    expect(container.querySelector("[data-slot='slider-range']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='slider-thumb']").length).toBe(1);
    unmount();
  });

  it("无 defaultValue 时按 min/max 渲染两个 Thumb", () => {
    const { container, unmount } = renderComponent(<Slider />);
    expect(container.querySelectorAll("[data-slot='slider-thumb']").length).toBe(2);
    unmount();
  });

  it("受控 value 覆盖 defaultValue", () => {
    const { container, unmount } = renderComponent(<Slider value={[10, 90]} defaultValue={[25]} />);
    expect(container.querySelectorAll("[data-slot='slider-thumb']").length).toBe(2);
    unmount();
  });
});
