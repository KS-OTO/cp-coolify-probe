/**
 * sitemap 生成逻辑测试。
 *
 * 直接调用 `generateSitemapEntries` 断言：
 * - 每个公开路由生成 3 个语言条目（共 9 条）
 * - 条目 url 带语言前缀（prefix-all）
 * - 每个条目包含三语 alternates.languages 与 x-default
 * - x-default 指向默认语言 zh-CN 的对应路由
 */
import { beforeEach, describe, it, expect, mock } from "bun:test";

import { PUBLIC_ROUTES, SITE_URL } from "../config/seo";

const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));
mock.module("server-only", () => ({}));
mock.module("@/data/system-settings", () => ({ getAllSettings: mockGetAllSettings }));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { default: sitemap, generateSitemapEntries } = await import("./sitemap");

beforeEach(() => {
  mockGetAllSettings.mockReset();
  mockGetAllSettings.mockResolvedValue({});
});

const BASE_URL = "https://example.com";

describe("generateSitemapEntries（SEO 三语 sitemap）", () => {
  const entries = generateSitemapEntries(BASE_URL);

  it("每个公开路由应生成 3 个语言条目", () => {
    expect(entries).toHaveLength(PUBLIC_ROUTES.length * 3);
  });

  it("SITE_URL 默认应为生产占位地址", () => {
    expect(SITE_URL).toBe(BASE_URL);
  });

  it("每个条目的 url 应带语言前缀且以基地址开头", () => {
    for (const entry of entries) {
      expect(entry.url).toMatch(/^https:\/\/example\.com\/(zh-CN|zh-HK|en)(\/|$)/);
    }
  });

  it("所有条目 url 应全局唯一", () => {
    const urls = entries.map((entry) => entry.url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("每个条目都应包含三语 alternates.languages 与 x-default", () => {
    for (const entry of entries) {
      const languages = entry.alternates?.languages;
      expect(languages, "条目应包含 alternates.languages").toBeDefined();
      expect(languages?.["zh-CN"], "应包含 zh-CN 备用地址").toBeDefined();
      expect(languages?.["zh-HK"], "应包含 zh-HK 备用地址").toBeDefined();
      expect(languages?.en, "应包含 en 备用地址").toBeDefined();
      expect(languages?.["x-default"], "应包含 x-default 备用地址").toBeDefined();
      expect(Object.keys(languages ?? {})).toHaveLength(4);
    }
  });

  it("x-default 应指向默认语言（zh-CN）的对应路由", () => {
    for (const entry of entries) {
      const xDefault = entry.alternates?.languages?.["x-default"];
      expect(xDefault).toMatch(/^https:\/\/example\.com\/zh-CN(\/|$)/);
    }
  });

  it("兼容基地址尾斜杠，不产生双斜杠 URL", () => {
    const slashEntries = generateSitemapEntries(`${BASE_URL}/`);
    for (const entry of slashEntries) {
      expect(entry.url.includes("//zh-CN") || entry.url.includes("//en")).toBe(false);
      expect(entry.url).toMatch(/^https:\/\/example\.com\//);
    }
  });

  it("首页应覆盖三个语言条目", () => {
    const homeUrls = entries
      .filter((entry) => entry.url.match(/^https:\/\/example\.com\/(zh-CN|zh-HK|en)$/))
      .map((entry) => entry.url)
      .toSorted();
    expect(homeUrls).toEqual(["https://example.com/en", "https://example.com/zh-CN", "https://example.com/zh-HK"]);
  });

  it("不同路由的条目应使用相同的三语地址集合结构", () => {
    for (const route of PUBLIC_ROUTES) {
      const routeEntries = entries.filter((entry) => entry.url.includes(route === "/" ? "/zh-CN" : route));
      expect(routeEntries.length, `路由 ${route} 应有 3 个条目`).toBe(3);
    }
  });
});

describe("sitemap（Next 约定入口）", () => {
  it("默认导出与显式生成一致（同一契约，供 Next 路由消费）", async () => {
    await expect(sitemap()).resolves.toEqual(generateSitemapEntries());
  });

  it("站点设置地址优先于环境变量默认值", async () => {
    mockGetAllSettings.mockResolvedValue({ "site.url": "https://db.example" });
    const entries = await sitemap();
    expect(entries.every((entry) => entry.url.startsWith("https://db.example/"))).toBe(true);
  });
});
