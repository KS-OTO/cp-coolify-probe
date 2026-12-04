import React from "react";

/**
 * 用户故事（issue #74）：
 * 作为国际化 SaaS 系统，当 notFound() 汇入 /_not-found 通道（无布局宿主）
 * 时，global-not-found 应独立渲染完整品牌化 404 文档（自带 html/body，
 * html lang 按 locale），内容与 app/not-found 同构（Badge 错误 404 +
 * 返回首页链接）。
 *
 * 实现说明：
 * - global-not-found 为 async Server Component（内部 `await getLocale()`），
 *   使用 renderToReadableStream 收集异步渲染 HTML（同 not-found.test.tsx）。
 * - 先注册 mock、再动态 import 组件（bun mock.module 无法拦截静态导入的
 *   子路径导出）。
 */
import { describe, it, expect, mock } from "bun:test";

// eslint-disable-next-line no-restricted-imports
import { renderToReadableStream } from "react-dom/server";

mock.module("next-intlayer/server", () => ({
  getLocale: mock(async () => "zh-CN"),
}));

mock.module("intlayer", () => ({
  getHTMLTextDir: mock(() => "ltr"),
  getIntlayer: mock((key: string) => {
    if (key === "not-found") {
      return {
        statusLabel: "错误 404",
        title: "找不到这个页面",
        description: "链接可能已失效、页面已移动，或地址输入有误。",
        backHome: "返回首页",
        goDashboard: "前往控制台",
        supportHint: "如果你认为这是系统问题，请联系支持团队。",
      };
    }
    return {};
  }),
  getLocalizedUrl: mock((path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`)),
}));

const { default: GlobalNotFound } = await import("./global-not-found");

describe("GlobalNotFound（全局 404 兜底文档）", () => {
  async function renderToString(element: React.ReactElement): Promise<string> {
    const stream = await renderToReadableStream(element);
    return new Response(stream).text();
  }

  it("渲染完整文档：自带 <html lang> 与 <body>", async () => {
    const html = await renderToString(React.createElement(GlobalNotFound));
    expect(html).toContain('<html lang="zh-CN"');
    expect(html).toContain("<body");
  });

  it("渲染品牌 404 内容（错误 404 Badge + 返回首页）", async () => {
    const html = await renderToString(React.createElement(GlobalNotFound));
    expect(html).toContain("错误 404");
    expect(html).toContain('id="not-found-title"');
    expect(html).toContain("返回首页");
  });

  it("无效 locale 回落 defaultLocale 渲染（纵深防御）", async () => {
    // 模拟 getLocale 返回非法值：组件应以 zh-CN 兜底渲染而非抛错
    mock.module("next-intlayer/server", () => ({
      getLocale: mock(async () => "api-doc"),
    }));
    const { default: Reloaded } = await import("./global-not-found");
    const html = await renderToString(React.createElement(Reloaded));
    expect(html).toContain('<html lang="zh-CN"');
  });
});
