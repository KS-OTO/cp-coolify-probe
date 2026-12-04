/// <reference lib="dom" />

/**
 * AuthLayout 测试。
 *
 * - 品牌区渲染 Logo、标题/副标题（intlayer 字典）、版权年份
 * - 左右两侧各渲染一个 LanguageSwitcher（左侧 compact）
 * - children 渲染在右表单区
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockUseIntlayer = mock(() => ({}));

mock.module("next-intlayer", () => ({
  useIntlayer: mockUseIntlayer,
}));

mock.module("@/components/layout/LanguageSwitcher", () => ({
  default: ({ compact }: { compact?: boolean }) =>
    React.createElement("div", {
      "data-testid": "language-switcher",
      "data-compact": compact ? "true" : "false",
    }),
}));

const { default: AuthLayout } = await import("./AuthLayout");

function renderLayout(children?: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        AuthLayout,
        null,
        children ?? React.createElement("span", { "data-testid": "child" }, "表单内容"),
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

beforeEach(() => {
  mockUseIntlayer.mockReset();
  mockUseIntlayer.mockReturnValue({
    "layout.auth.brandTitle": "品牌标题",
    "layout.auth.brandSubtitle": "品牌副标题",
  });
});

describe("AuthLayout", () => {
  it("渲染品牌区标题/副标题与品牌名", () => {
    const { container, unmount } = renderLayout();
    expect(container.textContent).toContain("Open Template");
    expect(container.textContent).toContain("品牌标题");
    expect(container.textContent).toContain("品牌副标题");
    unmount();
  });

  it("渲染版权年份", () => {
    const { container, unmount } = renderLayout();
    expect(container.textContent).toContain(`© ${new Date().getFullYear()}`);
    unmount();
  });

  it("左右两侧各渲染一个 LanguageSwitcher（左侧 compact）", () => {
    const { container, unmount } = renderLayout();
    const switchers = container.querySelectorAll('[data-testid="language-switcher"]');
    expect(switchers.length).toBe(2);
    expect(switchers[0]?.getAttribute("data-compact")).toBe("true");
    expect(switchers[1]?.getAttribute("data-compact")).toBe("false");
    unmount();
  });

  it("渲染 children", () => {
    const { container, unmount } = renderLayout();
    expect(container.querySelector('[data-testid="child"]')?.textContent).toBe("表单内容");
    unmount();
  });
});
