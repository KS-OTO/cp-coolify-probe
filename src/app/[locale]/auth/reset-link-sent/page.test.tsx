/// <reference lib="dom" />

/**
 * P06 重置链接已发送页（reset-link-sent/page.tsx）测试：
 * - 渲染 AuthLayout 包裹的 Auth view="resetLinkSent"；
 * - generateMetadata 返回非空 title/description 且读取 auth-reset-link-sent 字典。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { renderToStaticMarkup } from "react-dom/server";

const mockGetIntlayer = mock((key: string) => ({
  title: `标题-${key}`,
  subtitle: `副标题-${key}`,
}));
mock.module("intlayer", () => ({ getIntlayer: mockGetIntlayer }));

// 认证视图 stub（避免加载 @better-auth-ui 生态）
mock.module("@/components/auth/auth", () => ({
  Auth: (props: { view?: string }) => React.createElement("div", { "data-testid": "auth-view" }, props.view),
}));
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));

const { default: ResetLinkSentPage, generateMetadata } = await import("./page");

function renderHtml(el: React.ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(el);
  return container;
}

describe("ResetLinkSentPage（P06 重置链接已发送页）", () => {
  it("渲染 AuthLayout 包裹的 resetLinkSent 视图", () => {
    const container = renderHtml(ResetLinkSentPage());
    expect(container.querySelector("[data-testid='auth-layout']")).not.toBeNull();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("resetLinkSent");
  });

  it("generateMetadata 返回非空 title/description 并读取 auth-reset-link-sent 字典", () => {
    mockGetIntlayer.mockClear();
    const meta = generateMetadata();
    expect(meta.title).toBe("标题-auth-reset-link-sent");
    expect(meta.description).toBe("副标题-auth-reset-link-sent");
    expect(mockGetIntlayer).toHaveBeenCalledWith("auth-reset-link-sent");
  });
});
