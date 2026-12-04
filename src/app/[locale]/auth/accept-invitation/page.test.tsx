/// <reference lib="dom" />

/**
 * 组织邀请接受页（auth/accept-invitation/page.tsx）测试：
 * - 渲染 AuthLayout 包裹的官方 accept-invitation 视图；
 * - generateMetadata 返回非空 title/description。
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

// 认证视图 stub（避免加载 @better-auth-ui 生态）
mock.module("intlayer", () => ({
  getIntlayer: (_key: string, locale: string) =>
    locale === "en"
      ? {
          "metadata.acceptInvitation.title": "Organization invitation",
          "metadata.acceptInvitation.description": "Accept or decline the invitation to join",
        }
      : {
          "metadata.acceptInvitation.title": "组织邀请",
          "metadata.acceptInvitation.description": "接受或拒绝加入组织的邀请",
        },
}));

mock.module("@/components/auth/auth", () => ({
  Auth: (props: { path?: string; view?: string }) =>
    React.createElement("div", { "data-testid": "auth-view" }, props.path ?? props.view),
}));
mock.module("@/components/layout/AuthLayout", () => ({
  default: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "auth-layout" }, children),
}));

const { default: AcceptInvitationPage, generateMetadata } = await import("./page");

/**
 * 渲染页面为静态 HTML。
 *
 * @param el - React 元素
 * @returns 包含渲染结果的容器
 */
function renderHtml(el: React.ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(el);
  return container;
}

describe("AcceptInvitationPage（组织邀请接受页）", () => {
  it("渲染 AuthLayout 包裹的 accept-invitation 视图", () => {
    const container = renderHtml(AcceptInvitationPage());
    expect(container.querySelector("[data-testid='auth-layout']")).not.toBeNull();
    expect(container.querySelector("[data-testid='auth-view']")?.textContent).toBe("accept-invitation");
  });

  it("generateMetadata 按 locale 返回三语文案（A-60：不再硬编码英文）", async () => {
    const en = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });
    const zh = await generateMetadata({ params: Promise.resolve({ locale: "zh-CN" }) });
    expect(en.title).toBeTruthy();
    expect(en.description).toBeTruthy();
    expect(zh.title).not.toBe(en.title);
  });
});
