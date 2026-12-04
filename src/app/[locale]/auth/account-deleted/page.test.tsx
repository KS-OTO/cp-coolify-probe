/// <reference lib="dom" />

/**
 * 账号删除完成页（auth/account-deleted/page.tsx）测试（A-35）。
 *
 * 契约：
 * - 字典驱动渲染标题 / 说明 / 跨设备说明（不硬编码文案）；
 * - 「返回登录」链接带当前 locale 前缀，非法 locale 回退默认语言；
 * - generateMetadata 取同组字典键并 noindex（删除结果页不应被收录）；
 * - 页面不读取会话（删除后回调链接可能在任意访客浏览器打开）。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { renderToStaticMarkup } from "react-dom/server";

const mockGetIntlayer = mock((key: string, locale?: string) => ({
  "accountDeleted.title": `账号已删除-${key}-${locale}`,
  "accountDeleted.description": `数据已删除-${locale}`,
  "accountDeleted.crossDeviceTitle": `跨设备-${locale}`,
  "accountDeleted.crossDeviceDescription": `回到原浏览器-${locale}`,
  "accountDeleted.backToSignIn": `返回登录-${locale}`,
}));
mock.module("intlayer", () => ({
  getIntlayer: mockGetIntlayer,
  getLocalizedUrl: (path: string, locale?: string) => (locale ? `/${locale}${path}` : path),
}));

const mockGetLocale = mock(async (): Promise<string> => "zh-CN");
mock.module("next-intlayer/server", () => ({ getLocale: () => mockGetLocale() }));

const { default: AccountDeletedPage, generateMetadata } = await import("./page");

/**
 * 渲染删除完成页。
 *
 * @returns 渲染后的容器
 */
async function renderHtml(): Promise<HTMLElement> {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(await AccountDeletedPage());
  return container;
}

describe("AccountDeletedPage（A-35 删除落点）", () => {
  it("渲染标题、结果说明与跨设备说明（字典驱动）", async () => {
    const container = await renderHtml();
    expect(container.textContent).toContain("账号已删除-auth-flows-zh-CN");
    expect(container.textContent).toContain("数据已删除-zh-CN");
    expect(container.textContent).toContain("跨设备-zh-CN");
    expect(container.textContent).toContain("回到原浏览器-zh-CN");
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("返回登录链接带 locale 前缀", async () => {
    const container = await renderHtml();
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("/zh-CN/auth/sign-in");
    expect(anchor?.textContent).toContain("返回登录-zh-CN");
  });

  it("非法 locale 回退默认语言", async () => {
    mockGetLocale.mockImplementationOnce(async () => "de-DE");
    const container = await renderHtml();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/zh-CN/auth/sign-in");
  });

  it("generateMetadata 走同组字典且 noindex", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });
    expect(meta.title).toBe("账号已删除-auth-flows-en");
    expect(meta.description).toBe("数据已删除-en");
    expect(meta.robots).toBe("noindex");
  });
});
