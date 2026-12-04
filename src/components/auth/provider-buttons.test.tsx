/// <reference lib="dom" />

/**
 * ProviderButtons 测试。
 *
 * - auto：<4 提供商 → vertical(flex-col)/full 文案；>=4 → horizontal/icon
 * - 显式 socialLayout 覆盖（grid → grid-cols-2/name）
 * - view 透传给 ProviderButton；无提供商时渲染空容器
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
}));

mock.module("./provider-button", () => ({
  ProviderButton: (props: { provider: string; view?: string; display?: string; className?: string | undefined }) =>
    React.createElement(
      "button",
      {
        "data-testid": "provider-button",
        "data-provider": props.provider,
        "data-view": props.view,
        "data-display": props.display,
      },
      props.provider,
    ),
}));

const { ProviderButtons } = await import("./provider-buttons");

function renderButtons(props?: { socialLayout?: string; view?: string }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ProviderButtons, props));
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
  mockUseAuth.mockReset();
});

describe("ProviderButtons", () => {
  it("auto 且 2 个提供商 → vertical 布局 + full 文案", () => {
    mockUseAuth.mockReturnValue({ socialProviders: ["google", "github"] });
    const { container, unmount } = renderButtons();
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("flex-col");
    const buttons = container.querySelectorAll('[data-testid="provider-button"]');
    expect(buttons.length).toBe(2);
    expect(buttons[0]?.getAttribute("data-display")).toBe("full");
    unmount();
  });

  it("auto 且 4 个提供商 → horizontal 布局 + icon 文案", () => {
    mockUseAuth.mockReturnValue({
      socialProviders: ["google", "github", "microsoft", "apple"],
    });
    const { container, unmount } = renderButtons();
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("flex-row");
    expect(root.className).toContain("flex-wrap");
    expect(container.querySelector('[data-testid="provider-button"]')?.getAttribute("data-display")).toBe("icon");
    unmount();
  });

  it("显式 grid 布局 → grid-cols-2 + name 文案", () => {
    mockUseAuth.mockReturnValue({ socialProviders: ["google", "github"] });
    const { container, unmount } = renderButtons({ socialLayout: "grid" });
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("grid");
    expect(root.className).toContain("grid-cols-2");
    expect(container.querySelector('[data-testid="provider-button"]')?.getAttribute("data-display")).toBe("name");
    unmount();
  });

  it("view 透传给每个 ProviderButton", () => {
    mockUseAuth.mockReturnValue({ socialProviders: ["google"] });
    const { container, unmount } = renderButtons({ view: "signUp" });
    expect(container.querySelector('[data-testid="provider-button"]')?.getAttribute("data-view")).toBe("signUp");
    unmount();
  });

  it("无提供商 → 渲染空容器", () => {
    mockUseAuth.mockReturnValue({ socialProviders: [] });
    const { container, unmount } = renderButtons();
    expect(container.querySelector('[data-testid="provider-button"]')).toBeNull();
    unmount();
  });
});
