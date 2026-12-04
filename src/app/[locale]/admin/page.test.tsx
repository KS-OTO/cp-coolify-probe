/// <reference lib="dom" />
import { describe, it, expect, mock, afterEach, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* ok */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

const mockPush = mock((_href: string) => {});
mock.module("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

const mockGetDashboardStats = mock(async () => ({
  ok: true,
  data: {
    userCount: 42,
    activeUserCount: 30,
    roleCount: 8,
    orgCount: 24,
    recentUsers: [
      {
        id: "u1",
        name: "张三",
        email: "zhang@example.com",
        createdAt: "2026-08-01T00:00:00.000Z",
      },
    ],
  },
}));
mock.module("@/actions/users", () => ({ adminGetDashboardStats: mockGetDashboardStats }));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-dashboard" || key === "semantic") {
      return new Proxy({}, { get: (_target, name) => String(name) });
    }
    return {};
  },
  useLocale: () => ({ locale: "zh-CN" }),
}));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatRelativeTime: () => "3 天前",
    formatDate: () => "2026-08-01",
    formatNumber: (value: number) => String(value),
  }),
}));

const { default: AdminDashboardPage } = await import("./page");

function r(ui: React.ReactElement) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  act(() => root.render(ui));
  return {
    c,
    u: () => {
      act(() => root.unmount());
      document.body.removeChild(c);
    },
  };
}

describe("AdminDashboardPage（A01 真实数据版）", () => {
  beforeEach(() => {
    mockGetDashboardStats.mockReset();
    mockGetDashboardStats.mockResolvedValue({
      ok: true,
      data: {
        userCount: 42,
        activeUserCount: 30,
        roleCount: 8,
        orgCount: 24,
        recentUsers: [
          {
            id: "u1",
            name: "张三",
            email: "zhang@example.com",
            createdAt: "2026-08-01T00:00:00.000Z",
          },
        ],
      },
    });
  });

  it("应渲染而不崩溃", () => {
    const { c, u } = r(React.createElement(AdminDashboardPage));
    expect(c).not.toBeNull();
    u();
  });

  it("应调用统计 action 并渲染真实数据（非 mock 假数据）", async () => {
    const { c, u } = r(React.createElement(AdminDashboardPage));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockGetDashboardStats).toHaveBeenCalled();
    expect(c.textContent).toContain("42");
    expect(c.textContent).toContain("8");
    expect(c.textContent).toContain("24");
    expect(c.textContent).toContain("张三");
    expect(c.textContent).not.toContain("1,280");
    u();
  });

  it("应渲染 4 张统计卡片", async () => {
    const { c, u } = r(React.createElement(AdminDashboardPage));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(c.querySelectorAll('[data-slot="card"]').length).toBeGreaterThanOrEqual(4);
    u();
  });

  it("应渲染快捷操作按钮与字典文案", () => {
    const { c, u } = r(React.createElement(AdminDashboardPage));
    expect(c.querySelectorAll('button[data-slot="button"]').length).toBeGreaterThanOrEqual(3);
    expect(c.textContent).toContain("goUsers");
    expect(c.textContent).toContain("goLoginLogs");
    expect(c.textContent).toContain("goOperationLogs");
    u();
  });

  it("统计加载失败时渲染错误态 + 重试", async () => {
    mockGetDashboardStats.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR", message: "查询失败" } });
    const { c, u } = r(React.createElement(AdminDashboardPage));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(c.textContent).toContain("loadFailed");
    u();
  });

  it("错误态点击重试重新拉取并恢复统计渲染", async () => {
    mockGetDashboardStats.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL_ERROR", message: "查询失败" } });
    const { c, u } = r(React.createElement(AdminDashboardPage));
    await act(async () => {
      await Promise.resolve();
    });
    expect(c.textContent).toContain("loadFailed");
    const retry = Array.from(c.querySelectorAll("button")).find((el) => (el.textContent ?? "") === "semantic.retry");
    expect(retry).toBeTruthy();
    await act(async () => {
      (retry as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(c.textContent).toContain("42");
    expect(c.textContent).toContain("张三");
    u();
  });
});

describe("AdminDashboardPage（快捷操作导航）", () => {
  it("点击快捷操作项 → 以本地化路径跳转", async () => {
    mockPush.mockClear();
    const { c, u } = r(React.createElement(AdminDashboardPage));
    await act(async () => {});
    const action = Array.from(c.querySelectorAll("button")).find((el) => (el.textContent ?? "").includes("goUsers"));
    expect(action).toBeTruthy();
    await act(async () => {
      (action as HTMLButtonElement).click();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(String(mockPush.mock.calls[0]?.[0])).toMatch(/^\/[a-zA-Z-]+\//);
    u();
  });

  it("P2-12/P2-13：APP 用户 / 公告管理入口跳转到对应后台页", async () => {
    for (const [label, target] of [
      ["goAppAccounts", "/admin/users?kind=app"],
      ["goAnnouncements", "/admin/content/announcements"],
    ] as const) {
      mockPush.mockClear();
      const { c, u } = r(React.createElement(AdminDashboardPage));
      await act(async () => {});
      const action = Array.from(c.querySelectorAll("button")).find((el) => (el.textContent ?? "").includes(label));
      expect(action, `缺少快捷入口: ${label}`).toBeTruthy();
      await act(async () => {
        (action as HTMLButtonElement).click();
      });
      expect(mockPush).toHaveBeenCalledTimes(1);
      expect(String(mockPush.mock.calls[0]?.[0])).toContain(target);
      u();
    }
  });
});
