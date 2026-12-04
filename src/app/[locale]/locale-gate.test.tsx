/**
 * LocaleGate 闸门测试（issue #74）
 *
 * 用户故事：作为安全审计者，我希望无效 locale 段（proxy matcher 排除的
 * 「api* 前缀」与「带点」路径漏入 `[locale]`）在布局内部抛出 notFound()，
 * 由 `[locale]/not-found.tsx` 边界渲染品牌化 404，而非静默兜底渲染 200 页。
 *
 * 实现说明：mock next/navigation 的 notFound（抛哨兵错误）后动态加载组件，
 * 直接以函数方式调用（Server Component 即函数）验证两分支。
 */
import { describe, it, expect, mock } from "bun:test";

// eslint-disable-next-line no-restricted-imports
import { renderToReadableStream } from "react-dom/server";

const NOT_FOUND_SENTINEL = "NEXT_NOT_FOUND_SENTINEL";

mock.module("next/navigation", () => ({
  notFound: () => {
    throw new Error(NOT_FOUND_SENTINEL);
  },
}));

const { default: LocaleGate } = await import("./locale-gate");

describe("LocaleGate（locale 合法性闸门）", () => {
  it("无效 locale（api* 前缀）：抛出 notFound()", () => {
    expect(() => LocaleGate({ locale: "api-doc", children: null })).toThrow(NOT_FOUND_SENTINEL);
  });

  it("无效 locale（带点路径）：抛出 notFound()", () => {
    expect(() => LocaleGate({ locale: "foo.bar", children: null })).toThrow(NOT_FOUND_SENTINEL);
  });

  it("合法 locale：原样放行子树", async () => {
    const element = LocaleGate({ locale: "zh-CN", children: <p>page-content</p> });
    const stream = await renderToReadableStream(element);
    const html = await new Response(stream).text();
    expect(html).toContain("page-content");
  });
});
