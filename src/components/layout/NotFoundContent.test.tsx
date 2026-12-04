/// <reference lib="dom" />

/**
 * NotFoundContent 共享 404 内容测试。
 *
 * - Badge 状态标签 + 超大装饰 404（aria-hidden）
 * - 主次操作 Button asChild + Link（无 <a><button> 嵌套）
 * - 支持提示
 */
import { describe, it, expect, mock, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("intlayer", () => ({
  getLocalizedUrl: mock((path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`)),
}));

import { NotFoundContent, type NotFoundContentData } from "./NotFoundContent";

const content: NotFoundContentData = {
  statusLabel: "错误 404",
  title: "找不到这个页面",
  description: "链接可能已失效、页面已移动，或地址输入有误。",
  backHome: "返回首页",
  goDashboard: "前往控制台",
  supportHint: "如果你认为这是系统问题，请联系支持团队。",
};

function render(props?: Partial<React.ComponentProps<typeof NotFoundContent>>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(NotFoundContent, {
        content,
        locale: "zh-CN",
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

describe("NotFoundContent", () => {
  it("渲染状态 Badge、用户可读标题与描述", () => {
    const { container, unmount } = render();
    expect(container.textContent).toContain("错误 404");
    expect(container.textContent).toContain("找不到这个页面");
    expect(container.textContent).toContain("链接可能已失效");
    unmount();
  });

  it("装饰 404 为 aria-hidden（读屏不重复播报）", () => {
    const { container, unmount } = render();
    const decor = Array.from(container.querySelectorAll('[aria-hidden="true"]')).find(
      (el) => el.textContent?.trim() === "404",
    );
    expect(decor).not.toBeNull();
    // 唯一 h1 是标题（非状态码）
    const h1 = container.querySelector("h1");
    expect(h1?.textContent).toContain("找不到这个页面");
    unmount();
  });

  it("主操作 Button asChild + Link（无 a 内嵌 button）", () => {
    const { container, unmount } = render();
    expect(container.querySelector("a[data-slot='button']")).not.toBeNull();
    expect(container.querySelector("a button")).toBeNull();
    unmount();
  });

  it("渲染支持提示；showGoDashboard=false 时隐藏次操作", () => {
    const { container, unmount } = render({ showGoDashboard: false });
    expect(container.textContent).toContain("请联系支持团队");
    expect(container.textContent).not.toContain("前往控制台");
    unmount();
  });
});
