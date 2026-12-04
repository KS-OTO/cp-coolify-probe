import type { ReactNode } from "react";
import React from "react";

/// <reference lib="dom" />
/**
 * 用户故事：
 * 作为国际化 SaaS 系统，根布局需要：
 * 1. 为三种语言（zh-CN / zh-HK / en）预生成静态路由（intlayer 官方 generateStaticParams）
 * 2. 根据 locale 从 intlayer 字典生成多语言 metadata（标题、描述、canonical、hreflang）
 * 3. 挂载 Provider 链（ThemeProvider → IntlayerProvider → AuthDataProvider →
 *    NextIntlClientProvider），并在其中挂载 AegisProvider（RUM）与全局 Toaster
 * 4. 按 locale 输出 `<html lang dir>`，并在 `<head>` 内联主题初始化脚本（防 FOUC 白闪）
 * 5. 非法 locale 由 LocaleGate 抛 notFound()（issue #74，不再静默兜底）
 * 6. 已启用 OAuth 提供方（DB 驱动）以 providerId 列表透传给登录数据层
 */
import { beforeEach, describe, it, expect, mock } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

// Mock aegis-web-sdk（RUM 初始化在客户端执行，布局测试不触达）
mock.module("aegis-web-sdk", () => ({ default: function AegisStub() {} }));

// Mock 站点品牌配置的数据源（issue #179：根布局元信息读 system_settings）
const mockGetAllSettings = mock(async (): Promise<Record<string, string>> => ({}));
mock.module("server-only", () => ({}));
mock.module("@/data/system-settings", () => ({ getAllSettings: mockGetAllSettings }));

// Mock intlayer 核心（metadata 字典与 URL 工具）
mock.module("intlayer", () => ({
  getHTMLTextDir: (locale: string) => (locale === "zh-HK" ? "rtl" : "ltr"),
  getIntlayer: (_key: string, locale: string) => ({
    title: `Open Template Base (${locale})`,
    description: `国际化 SaaS 业务系统脚手架 (${locale})`,
  }),
  getMultilingualUrls: (path: string) => {
    const suffix = path === "/" ? "" : path;
    return { "zh-CN": `/zh-CN${suffix}`, "zh-HK": `/zh-HK${suffix}`, en: `/en${suffix}` };
  },
}));

// Mock next-intlayer（Provider 桩；generateStaticParams 按配置语言内联——
// 官方实现即 locales.map(l => ({ locale: l }))，端到端由 dev/CI 实测验证）
mock.module("next-intlayer", () => ({
  generateStaticParams: () => [{ locale: "zh-CN" }, { locale: "zh-HK" }, { locale: "en" }],
}));

// Mock next-intlayer/server（IntlayerProvider 桩；真实实现依赖 Server Context，happy-dom 下不可用）
mock.module("next-intlayer/server", () => ({
  IntlayerProvider: ({ children, locale }: { children: ReactNode; locale: string }) => (
    <div data-testid="intlayer-provider" data-locale={locale}>
      {children}
    </div>
  ),
}));

// Mock next-intl（格式化 Provider 桩）
mock.module("next-intl", () => ({
  NextIntlClientProvider: ({ children, locale }: { children: ReactNode; locale: string }) => (
    <div data-testid="next-intl-provider" data-locale={locale}>
      {children}
    </div>
  ),
}));

// Mock next/script（非 Next 运行时下渲染为等价 <script>，保留可断言的 id/strategy/内联脚本）
mock.module("next/script", () => ({
  default: ({
    id,
    strategy,
    dangerouslySetInnerHTML,
  }: {
    id?: string;
    strategy?: string;
    dangerouslySetInnerHTML?: { __html: string };
  }) => <script id={id} data-strategy={strategy} dangerouslySetInnerHTML={dangerouslySetInnerHTML} />,
}));

// Mock next/navigation（issue #74：无效 locale 由 LocaleGate 抛 notFound，
// 布局测试断言其被触发而非静默兜底渲染）
const notFoundMock = mock(() => {
  throw new Error("NEXT_NOT_FOUND");
});
mock.module("next/navigation", () => ({ notFound: notFoundMock }));

// Mock 主题/认证/通知 Provider 桩（仅保留可观察的结构与关键 props）
mock.module("@/components/theme-provider", () => ({
  ThemeProvider: ({ children, defaultPreference }: { children: ReactNode; defaultPreference?: string }) => (
    <div data-testid="theme-provider" data-default-preference={defaultPreference}>
      {children}
    </div>
  ),
}));

mock.module("@/components/auth/auth-data-provider", () => ({
  AuthDataProvider: ({
    children,
    socialProviders,
    capabilities,
  }: {
    children: ReactNode;
    socialProviders: string[];
    capabilities?: { emailDeliveryReady?: boolean };
  }) => (
    <div
      data-testid="auth-data-provider"
      data-social-providers={socialProviders.join(",")}
      data-email-delivery-ready={String(capabilities?.emailDeliveryReady)}
    >
      {children}
    </div>
  ),
}));

mock.module("@/components/aegis-provider", () => ({
  AegisProvider: () => <div data-testid="aegis-provider" />,
}));

mock.module("@/components/ui/sonner", () => ({
  Toaster: ({ richColors, position }: { richColors?: boolean; position?: string }) => (
    <div data-testid="toaster" data-rich-colors={String(richColors)} data-position={position} />
  ),
}));

// Mock 已启用 OAuth 提供方（DB 驱动数据源；布局测试不连数据库）
mock.module("@/data/oauth-providers", () => ({
  getPublicOAuthProviders: mock(async () => [
    { providerId: "google", displayName: "Google" },
    { providerId: "github", displayName: "GitHub" },
  ]),
}));

// Mock 服务端能力面（契约 3；布局仅做 server→client 透传，不判定能力语义）
mock.module("@/lib/auth/config", () => ({
  parseTrustedProxies: () => [],
  buildAuthOptions: () => ({}),
  loadOAuthProviders: async () => [],
  getAuthCapabilities: mock(async () => ({
    emailDeliveryReady: true,
    emailVerificationRequired: true,
    magicLinkEnabled: true,
    deleteVerificationEnabled: true,
    changeEmailEnabled: true,
    twoFactorMethods: ["totp"],
    captchaReady: false,
    rememberMe: false,
  })),
}));

// 动态导入（非静态 import）：mock.module 必须在被测模块加载前注册
const { generateStaticParams, generateMetadata, default: RootLayout, viewport } = await import("./layout");

beforeEach(() => {
  mockGetAllSettings.mockReset();
  mockGetAllSettings.mockResolvedValue({});
});

/** 渲染根布局并返回可查询的文档（happy-dom DOMParser） */
async function renderLayout(locale: string, children: ReactNode = null): Promise<Document> {
  const markup = renderToStaticMarkup(await RootLayout({ children, params: Promise.resolve({ locale }) }));
  return new DOMParser().parseFromString(markup, "text/html");
}

describe("generateStaticParams", () => {
  it("应返回三种语言的路由参数", () => {
    const params = generateStaticParams();
    expect(params).toBeArray();
    expect(params).toHaveLength(3);
  });

  it("应包含 zh-CN 路由", () => {
    const params = generateStaticParams();
    expect(params.find((p) => p.locale === "zh-CN")).toBeDefined();
  });

  it("应包含 zh-HK 路由", () => {
    const params = generateStaticParams();
    expect(params.find((p) => p.locale === "zh-HK")).toBeDefined();
  });

  it("应包含 en 路由", () => {
    const params = generateStaticParams();
    expect(params.find((p) => p.locale === "en")).toBeDefined();
  });
});

describe("viewport", () => {
  it("按移动优先设置视口宽度与初始缩放", () => {
    expect(viewport).toEqual({ width: "device-width", initialScale: 1 });
  });
});

describe("generateMetadata", () => {
  it("对 zh-CN locale 应从字典取标题与描述并生成规范 URL", async () => {
    const result = await generateMetadata({
      params: Promise.resolve({ locale: "zh-CN" }),
    });

    expect(result).toBeDefined();
    expect(result.title).toBe("Open Template Base (zh-CN)");
    expect(result.description).toBe("国际化 SaaS 业务系统脚手架 (zh-CN)");
    // canonical/alternates 为绝对 URL（SITE_URL 默认占位）
    expect(result.alternates?.canonical).toBe("https://example.com/zh-CN");
    expect(result.alternates?.languages).toMatchObject({
      "zh-CN": "https://example.com/zh-CN",
      "zh-HK": "https://example.com/zh-HK",
      en: "https://example.com/en",
      "x-default": "https://example.com/zh-CN",
    });
    // Open Graph locale 为下划线格式（og 协议要求）
    expect(result.openGraph?.locale).toBe("zh_CN");
  });

  it("对 en locale 应返回英文元数据", async () => {
    const result = await generateMetadata({
      params: Promise.resolve({ locale: "en" }),
    });

    expect(result.title).toBe("Open Template Base (en)");
    expect(result.alternates?.canonical).toBe("https://example.com/en");
    expect(result.openGraph?.locale).toBe("en_US");
  });

  it("数据库站点名称/描述/地址/logo 覆盖字典并驱动 canonical/icons", async () => {
    mockGetAllSettings.mockResolvedValue({
      "site.name": "Acme",
      "site.description": "Acme description",
      "site.url": "https://acme.example",
      "site.logo": "/api/uploads/branding/site-logo/logo.png",
    });

    const result = await generateMetadata({
      params: Promise.resolve({ locale: "en" }),
    });

    expect(result.title).toBe("Acme");
    expect(result.description).toBe("Acme description");
    expect(result.metadataBase?.toString()).toBe("https://acme.example/");
    expect(result.alternates?.canonical).toBe("https://acme.example/en");
    expect(result.openGraph?.siteName).toBe("Acme");
    expect(result.openGraph?.images).toEqual([{ url: "https://acme.example/api/uploads/branding/site-logo/logo.png" }]);
    expect(result.icons).toMatchObject({
      icon: "https://acme.example/api/uploads/branding/site-logo/logo.png",
    });
  });

  it("未配置 logo → 回退默认图标", async () => {
    const result = await generateMetadata({
      params: Promise.resolve({ locale: "zh-CN" }),
    });
    expect(result.icons).toMatchObject({ icon: "https://example.com/default-favicon.ico" });
  });

  it("非法 locale 应回退到 zh-CN", async () => {
    const result = await generateMetadata({
      params: Promise.resolve({ locale: "fr-FR" }),
    });

    expect(result.title).toBe("Open Template Base (zh-CN)");
    expect(result.alternates?.canonical).toBe("https://example.com/zh-CN");
  });
});

describe("RootLayout", () => {
  it("按 locale 输出 html lang/dir 并在 head 内联主题初始化脚本", async () => {
    const doc = await renderLayout("zh-CN");

    expect(doc.documentElement.getAttribute("lang")).toBe("zh-CN");
    expect(doc.documentElement.getAttribute("dir")).toBe("ltr");

    const script = doc.querySelector("#theme-init");
    expect(script).not.toBeNull();
    // 脚本必须真正进入 head 且在首帧前执行（beforeInteractive）
    expect(doc.head.contains(script)).toBe(true);
    expect(script?.getAttribute("data-strategy")).toBe("beforeInteractive");
    expect(script?.textContent).toContain('localStorage.getItem("theme")');
    expect(script?.textContent).toContain('classList.toggle("dark", d)');
  });

  it("zh-HK 使用 intlayer 提供的文本方向（rtl）", async () => {
    const doc = await renderLayout("zh-HK");

    expect(doc.documentElement.getAttribute("lang")).toBe("zh-HK");
    expect(doc.documentElement.getAttribute("dir")).toBe("rtl");
  });

  it("非法 locale 由 LocaleGate 抛 notFound()（issue #74：不再静默兜底渲染 200 页）", async () => {
    await expect(renderLayout("fr-FR")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalled();
  });

  it("挂载 Provider 链（主题 → intlayer → 认证数据 → next-intl）并透传默认主题偏好", async () => {
    const doc = await renderLayout("en");

    const theme = doc.querySelector("[data-testid='theme-provider']");
    const intlayer = doc.querySelector("[data-testid='intlayer-provider']");
    const auth = doc.querySelector("[data-testid='auth-data-provider']");
    const intl = doc.querySelector("[data-testid='next-intl-provider']");

    expect(theme?.getAttribute("data-default-preference")).toBe("system");
    // 嵌套顺序即 Provider 装配顺序（外 → 内）
    expect(theme?.contains(intlayer)).toBe(true);
    expect(intlayer?.contains(auth)).toBe(true);
    expect(auth?.contains(intl)).toBe(true);
    expect(intl?.getAttribute("data-locale")).toBe("en");
  });

  it("把 DB 驱动的已启用 OAuth 提供方以 providerId 列表透传给登录数据层", async () => {
    const doc = await renderLayout("zh-CN");

    expect(doc.querySelector("[data-testid='auth-data-provider']")?.getAttribute("data-social-providers")).toBe(
      "google,github",
    );
  });

  it("挂载 AegisProvider（RUM）与全局 Toaster，并渲染子内容", async () => {
    const doc = await renderLayout("zh-CN", <main data-testid="page">页面内容</main>);

    expect(doc.querySelector("[data-testid='aegis-provider']")).not.toBeNull();

    const toaster = doc.querySelector("[data-testid='toaster']");
    expect(toaster?.getAttribute("data-rich-colors")).toBe("true");
    expect(toaster?.getAttribute("data-position")).toBe("top-center");

    expect(doc.querySelector("[data-testid='page']")?.textContent).toBe("页面内容");
  });
});
