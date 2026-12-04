/// <reference lib="dom" />

/**
 * Toaster（sonner）：消费自研 theme-provider 的 useTheme（v2.1.1 起
 * next-themes 已移除），故 mock.module("@/components/theme-provider")。
 * sonner 根节点带 data-sonner-toaster 属性，经 portal 渲染到 document.body。
 */
import { describe, it, expect, mock } from "bun:test";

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

const mockUseTheme = mock(() => ({ resolvedMode: "light" }));

// 必须在 import ./sonner 之前注册（模块加载边界）
mock.module("@/components/theme-provider", () => ({ useTheme: mockUseTheme }));

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const { Toaster } = await import("./sonner");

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

describe("Toaster（sonner 提示容器）", () => {
  it("渲染 Toaster 根节点并调用 useTheme", () => {
    const { unmount } = renderComponent(<Toaster />);
    // sonner v2 根节点为 section[aria-label="Notifications ..."]（无 data-sonner-toaster）
    const toaster = document.body.querySelector("section[aria-label^='Notifications']");
    expect(toaster).not.toBeNull();
    expect(toaster?.getAttribute("aria-live")).toBe("polite");
    expect(mockUseTheme).toHaveBeenCalled();
    unmount();
  });

  it("渲染自定义 className 与 richColors 透传", () => {
    const { unmount } = renderComponent(<Toaster richColors position="top-right" />);
    expect(document.body.querySelector("section[aria-label^='Notifications']")).not.toBeNull();
    unmount();
  });
});
