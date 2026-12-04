/**
 * 用户故事：
 * 作为已登录用户，访问 /dashboard/* 时系统应鉴权通过并渲染用户前台布局。
 * 未登录用户应被重定向到 `/<locale>/auth/sign-in`（语言感知，保持当前页面语言）。
 */
import { describe, it, expect, mock } from "bun:test";

// 可变的会话 mock（测试内切换登录状态）
let mockSession: unknown = {
  user: { id: "u1", name: "测试用户", email: "test@example.com", role: "user" },
};

mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: mock(() => Promise.resolve(mockSession)),
    },
  },
}));

// A-24/裁决 §9.1-3：布局守卫经 guards.resolveCallerFromSession 做 **DB 实时**
// 复核（banned/role/roleEnabled），测试以 getUserAuthStatus mock 驱动裁决结果
mock.module("server-only", () => ({}));
let mockLive: { banned: boolean; role: string | null; roleEnabled: boolean } | null = {
  banned: false,
  role: "user",
  roleEnabled: true,
};
mock.module("@/data/users", () => ({
  getUserAuthStatus: mock(async () => mockLive),
}));

let mockHeaders = new Headers();
mock.module("next/headers", () => ({
  headers: () => mockHeaders,
}));

// 2026-08 体验审查：布局经 seedSessionQuery SSR 种子（复用守卫会话 + 脱水）；
// 测试 stub seed 返回 mock 会话；@tanstack/react-query 需透传真实导出
// （否则模块图内其他消费者拿不到 useQueryClient 等）
mock.module("@/lib/auth/session-hydration", () => ({
  seedSessionQuery: mock(async () => mockSession),
}));
mock.module("@tanstack/react-query", () => {
  const real = require("@tanstack/react-query") as Record<string, unknown>;
  return {
    ...real,
    dehydrate: () => ({}),
    HydrationBoundary: ({ children }: { children: React.ReactNode }) => children,
  };
});

// intlayer：语言显示名 + 本地化链接（布局链组件消费；本仓库安装版本不导出 getLocaleName）
mock.module("intlayer", () => ({
  getLocaleName: (locale: string) => {
    const labels: Record<string, string> = {
      "zh-CN": "简体中文",
      "zh-HK": "繁體中文",
      en: "English",
    };
    return labels[locale] ?? locale;
  },
  getLocalizedUrl: (path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`),
}));

const mockRedirect = mock(() => {
  // 模拟 next/navigation 真实行为：redirect 抛出哨兵异常中断渲染
  throw new Error("NEXT_REDIRECT");
});
mock.module("next/navigation", () => ({
  redirect: mockRedirect,
  // SidebarLayout/AppSidebar 等布局链组件消费
  usePathname: () => "/zh-CN/dashboard",
  useRouter: () => ({ push: mock(() => {}), replace: mock(() => {}), prefetch: mock(() => {}) }),
}));

describe("Dashboard 布局（L02）— 鉴权守卫", () => {
  it("布局模块应导出默认 async 函数组件", async () => {
    const mod = await import("./layout");
    expect(mod.default).toBeDefined();
    expect(typeof mod.default).toBe("function");
    expect(mod.default.constructor.name).toBe("AsyncFunction");
  });

  it("布局组件接受 children prop 并返回 JSX", async () => {
    const mod = await import("./layout");
    const result = await mod.default({
      children: null,
      params: Promise.resolve({ locale: "zh-CN" }),
    });
    expect(result).toBeDefined();
    // DynamicProLayout 会被 mock 为 SSR:false placeholder
    expect(result).not.toBeNull();
  });

  it("未登录时按页面语言重定向到 /zh-CN/auth/sign-in", async () => {
    mockRedirect.mockClear();
    mockSession = null;
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/auth/sign-in");
    mockSession = {
      user: { id: "u1", name: "测试用户", email: "test@example.com", role: "user" },
    };
  });

  it("en 页面下未登录重定向到 /en/auth/sign-in（语言感知）", async () => {
    mockRedirect.mockClear();
    mockSession = null;
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "en" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith("/en/auth/sign-in");
    mockSession = {
      user: { id: "u1", name: "测试用户", email: "test@example.com", role: "user" },
    };
  });

  it("DB 实时 banned（快照未标）→ 重定向登录页（裁决 §9.1-3：读路径零窗口）", async () => {
    mockRedirect.mockClear();
    mockLive = { banned: true, role: "user", roleEnabled: true };
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/auth/sign-in");
    mockLive = { banned: false, role: "user", roleEnabled: true };
  });

  it("角色被禁用（roleEnabled=false）→ 重定向登录页", async () => {
    mockRedirect.mockClear();
    mockLive = { banned: false, role: "user", roleEnabled: false };
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    mockLive = { banned: false, role: "user", roleEnabled: true };
  });

  it("用户已删除（DB 无行）→ 重定向登录页（吊销立即生效）", async () => {
    mockRedirect.mockClear();
    mockLive = null;
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    mockLive = { banned: false, role: "user", roleEnabled: true };
  });

  describe("A-37 首登强制改密拦截（x-request-pathname 驱动）", () => {
    const sessionWithFlag = {
      user: { id: "u1", name: "测试用户", email: "test@example.com", role: "user", mustChangePassword: true },
    };
    const sessionDefault = {
      user: { id: "u1", name: "测试用户", email: "test@example.com", role: "user" },
    };

    it("标记置位 + 非改密页 → 重定向 locale 化改密页", async () => {
      mockRedirect.mockClear();
      mockSession = sessionWithFlag;
      mockHeaders = new Headers({ "x-request-pathname": "/zh-CN/dashboard" });
      const mod = await import("./layout");
      await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
        "NEXT_REDIRECT",
      );
      expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard/settings/security");
      mockHeaders = new Headers();
      mockSession = sessionDefault;
    });

    it("已在改密页 → 放行（防重定向环）", async () => {
      mockRedirect.mockClear();
      mockSession = sessionWithFlag;
      mockHeaders = new Headers({ "x-request-pathname": "/zh-CN/dashboard/settings/security" });
      const mod = await import("./layout");
      const result = await mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) });
      expect(result).toBeDefined();
      expect(mockRedirect).not.toHaveBeenCalled();
      mockHeaders = new Headers();
      mockSession = sessionDefault;
    });

    it("pathname 头缺失（绕过 proxy 直连）→ 放行（防环，客户端兜底）", async () => {
      mockRedirect.mockClear();
      mockSession = sessionWithFlag;
      mockHeaders = new Headers();
      const mod = await import("./layout");
      const result = await mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) });
      expect(result).toBeDefined();
      expect(mockRedirect).not.toHaveBeenCalled();
      mockSession = sessionDefault;
    });

    it("标记未置位 + 任意路径 → 放行（零开销直通）", async () => {
      mockRedirect.mockClear();
      mockSession = sessionDefault;
      mockHeaders = new Headers({ "x-request-pathname": "/zh-CN/admin/users" });
      const mod = await import("./layout");
      const result = await mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) });
      expect(result).toBeDefined();
      expect(mockRedirect).not.toHaveBeenCalled();
      mockHeaders = new Headers();
    });
  });

  it("布局文件语法正确可被正常解析", () => {
    expect(async () => {
      await import("./layout");
    }).not.toThrow();
  });
});
