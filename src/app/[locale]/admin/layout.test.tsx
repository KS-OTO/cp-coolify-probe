/**
 * 用户故事：
 * 作为管理员用户，访问 /admin/* 时系统应先验证登录状态再验证角色。
 * - 未登录用户重定向到 `/<locale>/auth/sign-in`（语言感知，保持当前页面语言）
 * - 非管理员用户重定向到 `/<locale>/dashboard`
 * - 管理员正常渲染
 */
import { describe, it, expect, mock } from "bun:test";

// 可变的会话 mock（测试内切换登录状态）
let mockSession: unknown = {
  user: { id: "admin-1", name: "管理员", email: "admin@example.com", role: "admin" },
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
  role: "admin",
  roleEnabled: true,
};
mock.module("@/data/users", () => ({
  getUserAuthStatus: mock(async () => mockLive),
}));

let mockHeaders = new Headers();
mock.module("next/headers", () => ({
  headers: () => mockHeaders,
}));

// 2026-08 体验审查：布局经 seedSessionQuery SSR 种子；测试 stub 返回 mock 会话；
// @tanstack/react-query 透传真实导出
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
const mockForbidden = mock(() => {
  // forbidden() 同样抛哨兵中断（Next 渲染 403 页）
  throw new Error("NEXT_FORBIDDEN");
});
mock.module("next/navigation", () => ({
  redirect: mockRedirect,
  // 前端审查 P1：非管理员抛 forbidden() 中断（Next 渲染 403 页）
  forbidden: mockForbidden,
  // SidebarLayout/AppSidebar 等布局链组件消费
  usePathname: () => "/zh-CN/admin",
  useRouter: () => ({ push: mock(() => {}), replace: mock(() => {}), prefetch: mock(() => {}) }),
}));

describe("Admin 布局（L03）— 鉴权 + 角色守卫", () => {
  it("布局模块应导出默认 async 函数组件", async () => {
    const mod = await import("./layout");
    expect(mod.default).toBeDefined();
    expect(typeof mod.default).toBe("function");
    expect(mod.default.constructor.name).toBe("AsyncFunction");
  });

  it("管理员 role='admin' 时正常渲染不重定向", async () => {
    const mod = await import("./layout");
    const result = await mod.default({
      children: null,
      params: Promise.resolve({ locale: "zh-CN" }),
    });
    expect(result).toBeDefined();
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
      user: { id: "admin-1", name: "管理员", email: "admin@example.com", role: "admin" },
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
      user: { id: "admin-1", name: "管理员", email: "admin@example.com", role: "admin" },
    };
  });

  it("非管理员抛 forbidden()（Next 渲染 403 页——前端审查 P1 修复）", async () => {
    mockForbidden.mockClear();
    mockRedirect.mockClear();
    mockSession = { user: { id: "u1", name: "普通用户", email: "u@example.com", role: "user" } };
    mockLive = { banned: false, role: "user", roleEnabled: true };
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-HK" }) })).rejects.toThrow(
      "NEXT_FORBIDDEN",
    );
    expect(mockForbidden).toHaveBeenCalledTimes(1);
    expect(mockRedirect).not.toHaveBeenCalled();
    mockSession = {
      user: { id: "admin-1", name: "管理员", email: "admin@example.com", role: "admin" },
    };
    mockLive = { banned: false, role: "admin", roleEnabled: true };
  });

  it("快照 admin 但 DB 实时已降权 → forbidden（cookieCache 快照窗口零残留）", async () => {
    mockForbidden.mockClear();
    mockLive = { banned: false, role: "normal-user", roleEnabled: true };
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_FORBIDDEN",
    );
    mockLive = { banned: false, role: "admin", roleEnabled: true };
  });

  it("DB 实时 banned（快照未标）→ 重定向登录页（裁决 §9.1-3：读路径零窗口）", async () => {
    mockRedirect.mockClear();
    mockLive = { banned: true, role: "admin", roleEnabled: true };
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/auth/sign-in");
    mockLive = { banned: false, role: "admin", roleEnabled: true };
  });

  it("用户已删除（DB 无行）→ 重定向登录页（吊销立即生效）", async () => {
    mockRedirect.mockClear();
    mockLive = null;
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    mockLive = { banned: false, role: "admin", roleEnabled: true };
  });

  it("布局文件语法正确可被正常解析", () => {
    expect(async () => {
      await import("./layout");
    }).not.toThrow();
  });
});

describe("Admin 布局 — A-37 首登强制改密拦截", () => {
  const adminWithFlag = {
    user: {
      id: "admin-1",
      name: "管理员",
      email: "admin@example.com",
      role: "admin",
      mustChangePassword: true,
    },
  };
  const adminDefault = {
    user: { id: "admin-1", name: "管理员", email: "admin@example.com", role: "admin" },
  };

  it("标记置位 + 管理面路径 → 重定向 locale 化改密页", async () => {
    mockRedirect.mockClear();
    mockSession = adminWithFlag;
    mockHeaders = new Headers({ "x-request-pathname": "/zh-CN/admin/users" });
    const mod = await import("./layout");
    await expect(mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard/settings/security");
    mockHeaders = new Headers();
    mockSession = adminDefault;
  });

  it("已在改密页 → 放行（防环）", async () => {
    mockRedirect.mockClear();
    mockSession = adminWithFlag;
    mockHeaders = new Headers({ "x-request-pathname": "/zh-CN/dashboard/settings/security" });
    const mod = await import("./layout");
    const result = await mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) });
    expect(result).toBeDefined();
    expect(mockRedirect).not.toHaveBeenCalled();
    mockHeaders = new Headers();
    mockSession = adminDefault;
  });

  it("pathname 头缺失 → 放行（防环，客户端兜底）", async () => {
    mockRedirect.mockClear();
    mockSession = adminWithFlag;
    mockHeaders = new Headers();
    const mod = await import("./layout");
    const result = await mod.default({ children: null, params: Promise.resolve({ locale: "zh-CN" }) });
    expect(result).toBeDefined();
    expect(mockRedirect).not.toHaveBeenCalled();
    mockSession = adminDefault;
  });
});
