/// <reference lib="dom" />

/**
 * NotFoundShell 共享 404 品牌外壳测试。
 *
 * 用户故事：作为访客，无论从 root 兜底页还是 global-not-found 进入 404，
 * 都看到一致的品牌外壳（Logo + 返回首页 + 404 内容区）。
 *
 * - 外壳结构：main[aria-labelledby] + header（Logo 文案 + backHome 链接）
 * - 链接按 locale 生成（prefix-all：/<locale>）
 * - NotFoundContent 子内容挂载（not-found-title 锚点存在）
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

import { NotFoundShell } from "./NotFoundShell";

const content = {
  statusLabel: "错误 404",
  title: "找不到这个页面",
  description: "链接可能已失效、页面已移动，或地址输入有误。",
  backHome: "返回首页",
  goDashboard: "前往控制台",
  supportHint: "如果你认为这是系统问题，请联系支持团队。",
};

function render(props?: Partial<React.ComponentProps<typeof NotFoundShell>>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(NotFoundShell, {
        content,
        locale: "zh-CN",
        ...props,
      }),
    );
  });
  return { container, root };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("NotFoundShell 共享 404 品牌外壳", () => {
  it("渲染 main 外壳与 not-found-title 锚点（aria-labelledby）", () => {
    const { container } = render();
    const main = container.querySelector("main");
    expect(main).not.toBeNull();
    expect(main?.getAttribute("aria-labelledby")).toBe("not-found-title");
    expect(container.querySelector("#not-found-title")).not.toBeNull();
  });

  it("header 含品牌文案与返回首页链接（按 locale 生成 /<locale>）", () => {
    const { container } = render({ locale: "zh-HK" });
    const links = [...container.querySelectorAll("header a")];
    expect(links.length).toBe(2);
    expect(links[0]!.getAttribute("href")).toBe("/zh-HK");
    expect(links[0]?.textContent).toContain("Open Template");
    expect(links[1]!.getAttribute("href")).toBe("/zh-HK");
    expect(links[1]?.textContent).toContain(content.backHome);
  });

  it("content 变化同步到返回首页链接（字典驱动）", () => {
    const { container } = render({
      content: { ...content, backHome: "Back to home" },
    });
    const links = [...container.querySelectorAll("header a")];
    expect(links[1]?.textContent).toContain("Back to home");
  });
});
