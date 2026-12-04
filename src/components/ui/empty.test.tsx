/// <reference lib="dom" />

/**
 * Empty 组件测试（shadcn CLI 安装的官方组合件）。
 *
 * - Empty/EmptyHeader/EmptyTitle/EmptyDescription/EmptyContent 结构渲染
 * - EmptyMedia 的 default / icon 变体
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

import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./empty";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Empty", () => {
  it("渲染完整结构（Header/Title/Description/Content）", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          Empty,
          null,
          React.createElement(
            EmptyHeader,
            null,
            React.createElement(EmptyTitle, null, "标题"),
            React.createElement(EmptyDescription, null, "说明"),
          ),
          React.createElement(EmptyContent, null, React.createElement("button", null, "操作")),
        ),
      );
    });
    expect(container.querySelector('[data-slot="empty"]')).not.toBeNull();
    expect(container.textContent).toContain("标题");
    expect(container.textContent).toContain("说明");
    expect(container.textContent).toContain("操作");
    act(() => root.unmount());
    document.body.removeChild(container);
  });

  it("EmptyMedia 默认变体渲染 data-variant=default 并合并 className", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(EmptyMedia, { className: "custom-media" }, "M"));
    });
    const icon = container.querySelector('[data-slot="empty-icon"]');
    expect(icon).not.toBeNull();
    expect(icon!.getAttribute("data-variant")).toBe("default");
    expect(icon!.className).toContain("custom-media");
    expect(icon!.className).toContain("bg-transparent");
    act(() => root.unmount());
    document.body.removeChild(container);
  });

  it("EmptyMedia icon 变体应用图标尺寸样式", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(EmptyMedia, { variant: "icon" }, "I"));
    });
    const icon = container.querySelector('[data-slot="empty-icon"]');
    expect(icon!.getAttribute("data-variant")).toBe("icon");
    expect(icon!.className).toContain("size-10");
    act(() => root.unmount());
    document.body.removeChild(container);
  });
});
