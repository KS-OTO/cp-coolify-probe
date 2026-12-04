/// <reference lib="dom" />

/**
 * ErrorState 共享错误页状态族测试（404/403/500/维护页同骨架）。
 *
 * - 状态 Badge + 装饰状态码（aria-hidden）
 * - 标题/描述/支持提示
 * - tone 切换（destructive Badge）
 * - children 操作区渲染
 */
import { describe, it, expect, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { ErrorState } from "./ErrorState";

const content = {
  statusLabel: "错误 404",
  title: "找不到这个页面",
  description: "链接可能已失效、页面已移动，或地址输入有误。",
  supportHint: "如果你认为这是系统问题，请联系支持团队。",
};

function render(props?: Partial<React.ComponentProps<typeof ErrorState>>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(ErrorState, {
        content,
        statusText: "404",
        titleId: "test-title",
        ...props,
      }),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ErrorState", () => {
  it("渲染状态 Badge、标题与描述", () => {
    const { container, unmount } = render();
    expect(container.textContent).toContain("错误 404");
    expect(container.textContent).toContain("找不到这个页面");
    expect(container.textContent).toContain("链接可能已失效");
    unmount();
  });

  it("装饰状态码 aria-hidden 且 h1 为唯一标题", () => {
    const { container, unmount } = render();
    const decor = Array.from(container.querySelectorAll('[aria-hidden="true"]')).find(
      (el) => el.textContent?.trim() === "404",
    );
    expect(decor).not.toBeNull();
    const h1 = container.querySelector("h1");
    expect(h1?.id).toBe("test-title");
    expect(h1?.textContent).toContain("找不到这个页面");
    unmount();
  });

  it("destructive tone 使用 destructive Badge", () => {
    const { container, unmount } = render({
      tone: "destructive",
      statusText: "500",
      content: { ...content, statusLabel: "错误 500" },
    });
    const badge = container.querySelector("[data-slot='badge']");
    expect(badge?.className).toContain("destructive");
    expect(container.textContent).toContain("错误 500");
    unmount();
  });

  it("children 操作区渲染；无 supportHint 时不渲染提示", () => {
    const { container, unmount } = render({
      content: { ...content, supportHint: undefined },
      children: React.createElement("button", null, "返回首页"),
    });
    expect(container.textContent).toContain("返回首页");
    expect(container.textContent).not.toContain("请联系支持团队");
    unmount();
  });
});
