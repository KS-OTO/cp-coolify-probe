/// <reference lib="dom" />

/**
 * OpenEmailButton 测试。
 *
 * - 已知邮箱提供商 → 渲染按钮 + QR tooltip 内容；点击打开登录页
 * - 未知提供商 → 返回 null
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

const mockWindowOpen = mock(() => null);
const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
}));

const { OpenEmailButton } = await import("./open-email-button");

function renderButton(props: { email: string; className?: string | undefined; variant?: string }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OpenEmailButton, props));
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
  mockWindowOpen.mockReset();
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({
    localization: {
      auth: {
        openEmailProvider: "打开 {{provider}}",
        scanToOpenEmailProvider: "扫码在另一台设备打开 {{provider}}",
      },
    },
  });
  window.open = mockWindowOpen as unknown as typeof window.open;
});

describe("OpenEmailButton", () => {
  it("已知提供商（Gmail）→ 渲染按钮", () => {
    const { container, unmount } = renderButton({ email: "user@gmail.com" });
    const button = container.querySelector("button");
    expect(button).not.toBeNull();
    expect(button?.textContent).toContain("打开 Gmail");
    unmount();
  });

  it("点击按钮 → window.open 到提供商登录页", () => {
    const { container, unmount } = renderButton({ email: "user@outlook.com" });
    const button = container.querySelector("button") as HTMLButtonElement;
    act(() => {
      button.click();
    });
    expect(mockWindowOpen).toHaveBeenCalledTimes(1);
    const [url, target, features] = mockWindowOpen.mock.calls[0] as [string, string, string];
    expect(url).toContain("outlook");
    expect(target).toBe("_blank");
    expect(features).toContain("noopener");
    unmount();
  });

  it("未知提供商 → 返回 null", () => {
    const { container, unmount } = renderButton({ email: "x@nowhere.test" });
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toBe("");
    unmount();
  });

  it("空邮箱 → 返回 null", () => {
    const { container, unmount } = renderButton({ email: "" });
    expect(container.querySelector("button")).toBeNull();
    unmount();
  });
});
