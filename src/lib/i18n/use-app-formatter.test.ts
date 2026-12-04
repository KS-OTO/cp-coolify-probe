/**
 * 应用级格式化 Hook（useAppFormatter）单元测试
 *
 * 用户故事：
 * - 作为开发者，我希望 useAppFormatter 提供语义化的 formatDate / formatNumber / formatRelativeTime 方法
 * - 作为开发者，我希望这些方法委托给 next-intl useFormatter（locale / timeZone 来自上下文）
 */
import { describe, expect, it, mock, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* ok */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act, useEffect } from "react";

import { createRoot } from "react-dom/client";
afterEach(() => {
  document.body.innerHTML = "";
});

// mock next-intl：useFormatter 返回记录调用参数的决定性格式化器，
// 断言 useAppFormatter 确实把参数委托给底层 API
mock.module("next-intl", () => ({
  useFormatter: () => ({
    dateTime: (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      `dateTime:${String(value)}:${options ? "opts" : "no-opts"}`,
    number: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      `number:${String(value)}:${options ? "opts" : "no-opts"}`,
    relativeTime: (date: Date | number, now?: number | Date) =>
      `relativeTime:${String(date)}:${now ? "has-now" : "no-now"}`,
  }),
}));

import { useAppFormatter, type UseAppFormatter } from "./use-app-formatter";

const T_MED = Date.UTC(2026, 7, 4);
const T_FROM = Date.UTC(2026, 7, 1);

function Probe() {
  const { formatDate, formatNumber, formatRelativeTime } = useAppFormatter();

  return React.createElement(
    "span",
    null,
    [
      formatDate(T_MED, { dateStyle: "medium" }),
      formatNumber(12345.678, { style: "currency" }),
      formatNumber(42),
      formatRelativeTime(T_FROM, T_MED),
    ].join(" | "),
  );
}

function renderProbe(): string {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Probe)));
  const text = container.textContent ?? "";
  act(() => root.unmount());
  document.body.removeChild(container);
  return text;
}

describe("useAppFormatter", () => {
  it("formatDate 委托给底层 dateTime 并透传 options", () => {
    expect(renderProbe()).toContain(`dateTime:${T_MED}:opts`);
  });

  it("formatNumber 委托给底层 number 并透传 options", () => {
    expect(renderProbe()).toContain("number:12345.678:opts");
  });

  it("formatNumber 未传 options 时以 undefined 透传", () => {
    expect(renderProbe()).toContain("number:42:no-opts");
  });

  it("formatRelativeTime 委托给底层 relativeTime 并透传参照时间", () => {
    expect(renderProbe()).toContain(`relativeTime:${T_FROM}:has-now`);
  });

  it("返回对象包含 formatDate / formatNumber / formatRelativeTime 三个方法", () => {
    let api: UseAppFormatter | undefined;

    function Capture() {
      const value = useAppFormatter();
      // 合规捕获：effect 中写外部变量
      useEffect(() => {
        api = value;
      });
      return React.createElement("span", null, "captured");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(Capture)));
    act(() => root.unmount());
    document.body.removeChild(container);

    expect(typeof api?.formatDate).toBe("function");
    expect(typeof api?.formatNumber).toBe("function");
    expect(typeof api?.formatRelativeTime).toBe("function");
  });
});
