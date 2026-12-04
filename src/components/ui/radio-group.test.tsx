/// <reference lib="dom" />

/**
 * RadioGroup 组件测试（shadcn CLI 安装的 radix 封装）。
 *
 * - 渲染 RadioGroupItem 并提供 radix 语义（role="radio"）
 * - onValueChange 回调
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { RadioGroup, RadioGroupItem } from "./radio-group";

afterEach(() => {
  document.body.innerHTML = "";
});

function renderGroup(onValueChange?: (v: string) => void) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        RadioGroup,
        { value: "a", onValueChange: onValueChange ?? mock(() => {}) },
        React.createElement(RadioGroupItem, { value: "a", id: "a" }),
        React.createElement(RadioGroupItem, { value: "b", id: "b" }),
      ),
    );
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

describe("RadioGroup", () => {
  it("渲染 RadioGroupItem 列表（role=radio）", () => {
    const { container, unmount } = renderGroup();
    const radios = container.querySelectorAll('[role="radio"]');
    expect(radios.length).toBe(2);
    unmount();
  });

  it("受控 value 选中对应项（aria-checked）", () => {
    const { container, unmount } = renderGroup();
    const radios = Array.from(container.querySelectorAll<HTMLElement>('[role="radio"]'));
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios[1].getAttribute("aria-checked")).toBe("false");
    unmount();
  });

  it("点击项触发 onValueChange", () => {
    const onValueChange = mock(() => {});
    const { container, unmount } = renderGroup(onValueChange);
    const second = container.querySelectorAll<HTMLElement>('[role="radio"]')[1];
    act(() => {
      second.click();
    });
    expect(onValueChange).toHaveBeenCalledWith("b");
    unmount();
  });
});
