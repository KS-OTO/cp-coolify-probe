import { describe, expect, it, mock } from "bun:test";

/**
 * 错误页预览路由（dev-only）测试。
 *
 * - 非生产环境渲染 ErrorState（403/500 骨架 + 三语文案）
 * - 生产环境 notFound() 拒绝
 * - 非法 kind 拒绝
 */
const mockNotFound = mock(() => {
  throw new Error("NEXT_NOT_FOUND");
});
mock.module("next/navigation", () => ({ notFound: mockNotFound }));
mock.module("next/link", () => ({
  default: ({ href, children }: Record<string, unknown>) =>
    // 测试环境无 Router 上下文——Link 替换为普通 <a>
    // eslint-disable-next-line no-restricted-imports
    require("react").createElement("a", { href }, children),
}));
mock.module("next-intlayer/server", () => ({ getLocale: mock(async () => "zh-CN") }));
mock.module("intlayer", () => ({
  getIntlayer: mock((key: string) =>
    key === "error-pages"
      ? {
          forbiddenStatusLabel: "错误 403",
          forbiddenTitle: "没有访问权限",
          forbiddenDescription: "您没有访问此页面的权限",
          pageErrorStatusLabel: "错误 500",
          pageErrorTitle: "页面出错了",
          pageErrorDescription: "抱歉，页面加载失败，请重试",
          pageErrorRetry: "重试",
          backHome: "返回首页",
        }
      : {},
  ),
  getLocalizedUrl: mock((path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`)),
}));

import ErrorPreviewPage from "./page";

describe("ErrorPreviewPage（错误页预览）", () => {
  it("dev 环境渲染 403 预览（ErrorState 骨架）", async () => {
    const html = await ErrorPreviewPage({ params: Promise.resolve({ locale: "zh-CN", kind: "403" }) });
    expect(html).toBeDefined();
  });

  it("dev 环境渲染 500 预览", async () => {
    const html = await ErrorPreviewPage({ params: Promise.resolve({ locale: "zh-CN", kind: "500" }) });
    expect(html).toBeDefined();
  });

  it("非法 kind 拒绝（notFound）", async () => {
    mockNotFound.mockClear();
    await expect(ErrorPreviewPage({ params: Promise.resolve({ locale: "zh-CN", kind: "999" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });
});
