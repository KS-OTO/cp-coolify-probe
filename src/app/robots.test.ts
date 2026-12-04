/**
 * robots 配置生成逻辑测试。
 *
 * 断言契约（prefix-all 路由模式）：
 * - disallow 使用 斜杠星号 + 路径 的通配模式（覆盖任意语言前缀下的私有路径）
 * - allow 枚举三语公开登录/注册页（最长匹配优先于通配 disallow）
 * - sitemap 与 host 指向站点基地址（兼容尾斜杠输入）
 */
import { beforeEach, describe, it, expect, mock } from "bun:test";

import { DISALLOWED_ROUTES, SITE_URL, robotsAllowPatterns, toAbsoluteUrl } from "../config/seo";

const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));
mock.module("server-only", () => ({}));
mock.module("@/data/system-settings", () => ({ getAllSettings: mockGetAllSettings }));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { default: robots, generateRobotsConfig } = await import("./robots");

beforeEach(() => {
  mockGetAllSettings.mockReset();
  mockGetAllSettings.mockResolvedValue({});
});

const BASE_URL = "https://example.com";

describe("generateRobotsConfig（SEO robots.txt，prefix-all 模式）", () => {
  const config = generateRobotsConfig(BASE_URL);
  const rule = config.rules as {
    userAgent?: string;
    allow?: string | string[];
    disallow?: string | string[];
  };

  it("SITE_URL 默认应为生产占位地址（无尾斜杠）", () => {
    expect(SITE_URL).toBe(BASE_URL);
  });

  it("disallow 应为语言前缀通配模式", () => {
    for (const route of DISALLOWED_ROUTES) {
      expect(rule.disallow).toContain(`/*${route}`);
    }
  });

  it("allow 应包含根路径与三语公开登录/注册页", () => {
    expect(rule.allow).toContain("/");
    for (const pattern of robotsAllowPatterns()) {
      expect(rule.allow).toContain(pattern);
    }
  });

  it("allow 明细应长于对应 disallow 通配（最长匹配优先）", () => {
    const patterns = robotsAllowPatterns();
    expect(patterns.some((p) => p.length > "/*/auth".length)).toBe(true);
  });

  it("应声明全局 userAgent", () => {
    expect(rule.userAgent).toBe("*");
  });

  it("应指向 sitemap 与 host（兼容尾斜杠基地址）", () => {
    const configWithSlash = generateRobotsConfig(`${BASE_URL}/`);
    expect(config.sitemap).toBe(`${BASE_URL}/sitemap.xml`);
    expect(config.host).toBe(BASE_URL);
    expect(configWithSlash.sitemap).toBe(`${BASE_URL}/sitemap.xml`);
  });
});

describe("toAbsoluteUrl（绝对 URL 规范化）", () => {
  it("拼接相对路径", () => {
    expect(toAbsoluteUrl("/zh-CN", BASE_URL)).toBe(`${BASE_URL}/zh-CN`);
  });

  it("兼容 baseUrl 尾斜杠，不产生双斜杠", () => {
    expect(toAbsoluteUrl("/zh-CN", `${BASE_URL}/`)).toBe(`${BASE_URL}/zh-CN`);
  });

  it("兼容无前导斜杠路径", () => {
    expect(toAbsoluteUrl("zh-CN", BASE_URL)).toBe(`${BASE_URL}/zh-CN`);
  });
});

describe("robots（Next 约定入口）", () => {
  it("默认导出与显式配置生成一致（同一契约，供 Next 路由消费）", async () => {
    await expect(robots()).resolves.toEqual(generateRobotsConfig());
  });

  it("站点设置地址优先于环境变量默认值", async () => {
    mockGetAllSettings.mockResolvedValue({ "site.url": "https://db.example" });
    const config = await robots();
    expect(config.host).toBe("https://db.example");
    expect(config.sitemap).toBe("https://db.example/sitemap.xml");
  });
});
