import React from "react";

/**
 * 用户故事：
 * 作为国际化 SaaS 系统，当用户访问不存在的路由时，
 * 404 页面应以 shadcn Empty 构图呈现（Badge 状态标签 + 超大 404 + 主次操作），
 * 操作按钮使用 `Button asChild + Link`（避免 `<a><button>` 嵌套交互元素），
 * 并提供「返回首页」链接到根路径。
 *
 * 实现说明：
 * - not-found 为 async Server Component（内部 `await getLocale()`），
 *   React 19 的 legacy renderToStaticMarkup 不支持异步组件，
 *   因此改用 renderToReadableStream 在服务端等待异步渲染后收集 HTML。
 * - bun 1.3.14 的 mock.module 无法拦截「静态导入的子路径导出」
 *   （如 next-intlayer/server），此处改为先注册 mock、再用动态
 *   import 加载组件，确保组件内部的静态导入被正确替换。
 */
import { describe, it, expect, mock } from "bun:test";

// eslint-disable-next-line no-restricted-imports
import { renderToReadableStream } from "react-dom/server";

// Mock locale 检测与字典读取（避免依赖 next-intlayer 头/Cookie 与 intlayer 构建产物）
mock.module("next-intlayer/server", () => ({
  getLocale: mock(async () => "zh-CN"),
}));

mock.module("intlayer", () => ({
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
  // prefix-all 模式：首页链接为 `/<locale>`
  getLocalizedUrl: mock((path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`)),
}));

// 动态导入组件模块图（见文件头说明：先注册 mock 再加载）
const { default: NotFound } = await import("./not-found");

describe("NotFound（404 兜底页）", () => {
  async function renderToString(element: React.ReactElement): Promise<string> {
    const stream = await renderToReadableStream(element);
    return new Response(stream).text();
  }

  it("渲染状态 Badge（错误 404）与超大装饰 404", async () => {
    const html = await renderToString(React.createElement(NotFound));
    expect(html).toContain("错误 404");
    // 装饰性超大 404（aria-hidden）
    expect(html).toMatch(/aria-hidden="true"[^>]*>404</);
  });

  it("渲染用户可读标题与描述（非状态码作标题）", async () => {
    const html = await renderToString(React.createElement(NotFound));
    expect(html).toContain("找不到这个页面");
    expect(html).toContain("链接可能已失效");
  });

  it("渲染支持提示", async () => {
    const html = await renderToString(React.createElement(NotFound));
    expect(html).toContain("请联系支持团队");
  });

  it("主操作：Button asChild 包裹 Link（无 <a><button> 嵌套）", async () => {
    const html = await renderToString(React.createElement(NotFound));
    // Button asChild 渲染为带 data-slot="button" 的 <a>（不允许 a 内嵌 button）
    expect(html).toMatch(/<a[^>]*data-slot="button"[^>]*href="\/zh-CN"[^>]*>/);
    expect(html).toContain("返回首页");
    expect(html).not.toMatch(/<a[^>]*>[\s\S]*<button/);
  });

  it("渲染「前往控制台」次操作链接（/zh-CN/dashboard）", async () => {
    const html = await renderToString(React.createElement(NotFound));
    expect(html).toMatch(/<a[^>]*href="\/zh-CN\/dashboard"/);
    expect(html).toContain("前往控制台");
  });
});
