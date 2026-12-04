/// <reference lib="dom" />

/**
 * Calendar（react-day-picker v10）：用 defaultMonth 固定渲染月份，
 * 断言自定义 Root 输出的 data-slot="calendar" 与日按钮渲染。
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

import { Calendar } from "./calendar";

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

describe("Calendar（日历组件）", () => {
  it("defaultMonth 渲染日历根节点与日按钮", () => {
    const { container, unmount } = renderComponent(<Calendar defaultMonth={new Date(2026, 0, 15)} mode="single" />);
    expect(container.querySelector("[data-slot='calendar']")).not.toBeNull();
    expect(container.querySelectorAll("[data-day]").length).toBeGreaterThan(0);
    unmount();
  });

  it("captionLayout 默认渲染月份标签（存在前一月/下一月导航按钮）", () => {
    const { container, unmount } = renderComponent(<Calendar defaultMonth={new Date(2026, 5, 1)} />);
    expect(container.querySelectorAll("[data-slot='calendar'] button").length).toBeGreaterThanOrEqual(2);
    unmount();
  });

  it("无 defaultMonth 时以当前月份渲染，不崩溃", () => {
    const { container, unmount } = renderComponent(<Calendar />);
    expect(container.querySelector("[data-slot='calendar']")).not.toBeNull();
    unmount();
  });

  it("captionLayout=dropdown + showWeekNumber 渲染下拉选择器与周序号列", () => {
    const { container, unmount } = renderComponent(
      <Calendar defaultMonth={new Date(2026, 0, 15)} mode="single" captionLayout="dropdown" showWeekNumber />,
    );
    const calendar = container.querySelector("[data-slot='calendar']");
    expect(calendar).not.toBeNull();
    // 下拉式标题：存在 <select> 形式的月份/年份选择器
    expect(container.querySelectorAll("select").length).toBeGreaterThanOrEqual(1);
    // 周序号列渲染数字（WeekNumber 自定义组件）
    expect(container.querySelector(".rdp-week_number") ?? container.querySelector("[data-week-number]")).not.toBeNull();
    unmount();
  });
});
