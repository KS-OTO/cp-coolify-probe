/**
 * 站点品牌配置解析（issue #179）：系统设置 → 元信息/SEO 单一事实源。
 *
 * 覆盖：数据库覆盖、空值回落、URL 协议白名单、旧数据容忍、读取失败降级、
 * 基地址优先级（数据库 > NEXT_PUBLIC_SITE_URL > BETTER_AUTH_URL > 既有默认）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));

mock.module("server-only", () => ({}));
mock.module("@/data/system-settings", () => ({
  getAllSettings: mockGetAllSettings,
}));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { getSiteConfig, resolveSiteBaseUrl, resolveSiteConfig } = await import("./site-config");

beforeEach(() => {
  mockGetAllSettings.mockReset();
  mockGetAllSettings.mockResolvedValue({});
});

describe("resolveSiteConfig", () => {
  it("读取数据库键并 trim；站点地址去尾斜杠", () => {
    const config = resolveSiteConfig({
      "site.name": "  Acme  ",
      "site.description": "  Acme platform  ",
      "site.url": " https://acme.example/ ",
      "site.logo": " https://cdn.example/logo.png ",
    });
    expect(config).toEqual({
      name: "Acme",
      description: "Acme platform",
      url: "https://acme.example",
      logo: "https://cdn.example/logo.png",
    });
  });

  it("缺失键 → 空串（由调用方回落字典/默认图标）", () => {
    expect(resolveSiteConfig({})).toEqual({ name: "", description: "", url: "", logo: "" });
  });

  it("拒绝非 http(s) 的站点地址（防 javascript:/data: 进入 canonical/OG）", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "/relative", "ftp://x"]) {
      expect(resolveSiteConfig({ "site.url": url }).url).toBe("");
    }
  });

  it("容忍畸形 URL，不抛错", () => {
    expect(resolveSiteConfig({ "site.url": "not a url" }).url).toBe("");
  });
});

describe("resolveSiteBaseUrl", () => {
  it("数据库站点地址优先于环境变量", () => {
    expect(
      resolveSiteBaseUrl("https://db.example", {
        NEXT_PUBLIC_SITE_URL: "https://env.example",
      }),
    ).toBe("https://db.example");
  });

  it("数据库为空 → NEXT_PUBLIC_SITE_URL → BETTER_AUTH_URL 依次回落", () => {
    expect(resolveSiteBaseUrl("", { NEXT_PUBLIC_SITE_URL: "https://env.example/" })).toBe("https://env.example");
    expect(resolveSiteBaseUrl("", { BETTER_AUTH_URL: "https://auth.example" })).toBe("https://auth.example");
  });

  it("均未配置 → 保持既有默认基地址（不产生相对 canonical）", () => {
    expect(resolveSiteBaseUrl("", {})).toBe("https://example.com");
  });

  it("环境变量也可含尾斜杠，统一归一", () => {
    expect(resolveSiteBaseUrl("", { NEXT_PUBLIC_SITE_URL: "https://env.example///" })).toBe("https://env.example");
  });
});

describe("getSiteConfig", () => {
  it("读取 system_settings 并返回结构化配置", async () => {
    mockGetAllSettings.mockResolvedValue({
      "site.name": "DB Site",
      "site.description": "DB description",
      "site.url": "https://db.example",
      "site.logo": "/api/uploads/branding/site-logo/x.png",
    });
    await expect(getSiteConfig()).resolves.toEqual({
      name: "DB Site",
      description: "DB description",
      url: "https://db.example",
      logo: "/api/uploads/branding/site-logo/x.png",
    });
  });

  it("数据库读取失败 → 空配置（元信息回落字典，不阻断页面）", async () => {
    mockGetAllSettings.mockRejectedValue(new Error("db down"));
    await expect(getSiteConfig()).resolves.toEqual({
      name: "",
      description: "",
      url: "",
      logo: "",
    });
  });
});
