/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为访问者，首页应展示公告条、web_home_top 运营位轮播（有内容时）与 Landing 内容区。
 * 首页为 SSR Server 容器：数据经 @/data/content 服务端获取（匿名角色），
 * 内容停用/缺失时优雅降级（公告条与轮播隐藏，Landing 常驻）。
 */
import { describe, it, expect, mock, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

const mockPush = mock(() => {});

mock.module("server-only", () => ({}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

mock.module("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

mock.module("next-intlayer", () => {
  const layoutContent = require("@/app/[locale]/layout.content").default;
  const layoutZhCN = layoutContent.content.translation["zh-CN"];
  return {
    useLocale: () => ({ locale: "zh-CN", availableLocales: ["zh-CN", "zh-HK", "en"], setLocale: mock(() => {}) }),
    useIntlayer: (key: string) => {
      if (key === "layout") return layoutZhCN;
      if (key === "home") {
        return {
          title: "欢迎使用 Open Template Base",
          description: "基于 Bun + Next.js 16 的国际化 SaaS 业务系统脚手架，开箱即用。",
          ctaPrimary: "开始使用",
          featureI18n: "三语国际化",
          featureBun: "Bun + Next.js 16",
          featureAuth: "better-auth 认证",
          featureApi: "oRPC API",
        };
      }
      return {};
    },
  };
});

mock.module("intlayer", () => ({
  getLocalizedUrl: (p: string, l: string) => `/${l}${p}`,
}));

mock.module("@/lib/auth/client", () => ({
  authClient: { id: "auth-client-stub" },
}));

// PublicHeader 内官方 UserButton 需要的 Auth 上下文（未登录态）
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: { id: "auth-client-stub" },
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    viewPaths: {
      auth: {
        redirect: "redirect",
        signIn: "sign-in",
        signUp: "sign-up",
        forgotPassword: "forgot-password",
        resetPassword: "reset-password",
        resetLinkSent: "reset-link-sent",
        signOut: "sign-out",
        verifyEmail: "verify-email",
      },
      settings: { account: "account", security: "security" },
    },
    localization: {
      auth: { account: "账户", signIn: "登录", signUp: "注册", signOut: "退出登录" },
      settings: { settings: "设置", account: "账户", security: "安全" },
    },
    plugins: [],
    navigate: ({ to }: { to: string }) => mockPush(to),
  }),
  useSession: () => ({ data: null, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: () => ({ isPending: false }),
}));

mock.module("@/components/ui/carousel", () => ({
  Carousel: ({ children }: { children: React.ReactNode }) => <div data-slot="carousel">{children}</div>,
  CarouselContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CarouselItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CarouselPrevious: () => null,
  CarouselNext: () => null,
  useCarouselApi: () => null,
}));

mock.module("@/data/content", () => ({
  getPlacementByCode: async () => ({ id: "p1", code: "web_home_top" }),
  listVisibleBanners: async () => [
    {
      id: "b1",
      title: "双十一大促",
      imageUrl: "https://cdn.example.com/b1.jpg",
      mediaUrl: null,
      mediaType: null,
      linkType: "none",
      linkValue: null,
      linkTarget: "_self",
    },
  ],
  getBarAnnouncement: async () => ({ id: "a1", title: "系统维护通知" }),
}));

import HomePage from "./page";

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("HomePage（首页 P01，SSR 容器）", () => {
  it("应渲染公告条（服务端公告）", async () => {
    const tree = await HomePage();
    const { container, unmount } = renderComponent(tree);
    expect(container.textContent).toContain("系统维护通知");
    unmount();
  });

  it("应渲染运营位轮播（web_home_top 有内容时）", async () => {
    const tree = await HomePage();
    const { container, unmount } = renderComponent(tree);
    // 轮播渲染（运营位启用 + 有可见 Banner）；图片来自 BannerImage（mock 链路外）
    expect(container.querySelector('[data-slot="carousel"]')).not.toBeNull();
    unmount();
  });

  it("应渲染 PublicLayout（Header + Content + Footer）", async () => {
    const tree = await HomePage();
    const { container, unmount } = renderComponent(tree);
    expect(container.querySelector("header")).not.toBeNull();
    expect(container.querySelector("main")).not.toBeNull();
    expect(container.querySelector("footer")).not.toBeNull();
    unmount();
  });

  it("应渲染 Landing 内容区（标题 + CTA + 特性卡片）", async () => {
    const tree = await HomePage();
    const { container, unmount } = renderComponent(tree);
    expect(container.textContent).toContain("欢迎使用 Open Template Base");
    expect(container.textContent).toContain("开箱即用");
    expect(container.textContent).toContain("三语国际化");
    const cta = [...container.querySelectorAll('button[data-slot="button"]')].find((b) =>
      b.textContent?.includes("开始使用"),
    );
    expect(cta).not.toBeNull();
    unmount();
  });
});
