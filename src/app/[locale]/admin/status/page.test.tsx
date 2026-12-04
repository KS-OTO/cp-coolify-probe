/// <reference lib="dom" />

/**
 * 用户故事：
 * A11 系统运行状态页：
 * 作为管理员访问 /admin/status 时，应看到数据库连通性、版本信息与缓存状态；
 * 可点击刷新按钮重新探测（pending 态按钮禁用）；探测失败时展示错误态并支持重试。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const STATUS_OK = {
  status: "ok",
  version: "0.1.0",
  environment: "test",
  uptime: 3661,
  database: { status: "ok", latencyMs: 3 },
  cache: { sessionCacheEnabled: true, oauthProviderCached: false },
  buildTime: "2026-08-10T00:00:00.000Z",
};
const STATUS_DB_ERROR = {
  ...STATUS_OK,
  status: "error",
  database: { status: "error", latencyMs: 0 },
};

const mockGetSystemStatus = mock(async () => ({ ok: true, data: STATUS_OK }));
mock.module("@/actions/system", () => ({
  adminGetSystemStatus: mockGetSystemStatus,
}));
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-status") {
      return {
        title: "运行状态",
        description: "系统运行状态、数据库连通性与缓存概览",
        refresh: "刷新",
        refreshing: "探测中…",
        overallStatus: "整体状态",
        statusOk: "正常",
        statusDegraded: "降级",
        statusError: "异常",
        dbTitle: "数据库",
        dbConnected: "连通",
        dbDisconnected: "断开",
        dbLatency: "查询延迟",
        versionTitle: "版本信息",
        version: "版本",
        environment: "运行环境",
        uptime: "运行时长",
        buildTime: "构建时间",
        buildTimeUnknown: "未知",
        cacheTitle: "缓存状态",
        sessionCache: "会话缓存",
        oauthCache: "OAuth 提供方缓存",
        cacheEnabled: "已启用",
        cacheDisabled: "未启用",
        cacheNone: "无持久缓存",
        msgLoadFailed: "状态获取失败，请重试",
      };
    }
    if (key === "semantic") {
      return {
        "semantic.emptyTitle": "暂无数据",
        "semantic.emptyDescription": "暂无可用数据，请稍后重试",
        "semantic.noResultTitle": "未找到匹配结果",
        "semantic.noResultDescription": "请尝试调整筛选条件",
        "semantic.forbiddenTitle": "暂无权限",
        "semantic.forbiddenDescription": "请联系管理员开通权限",
        "semantic.errorTitle": "加载失败",
        "semantic.errorDescription": "网络异常，请稍后重试",
        "semantic.loading": "加载中...",
        "semantic.retry": "重试",
        "semantic.statusRunning": "进行中",
        "semantic.statusError": "失败",
        "semantic.statusDisabled": "已禁用",
        "semantic.statusPending": "待处理",
        "semantic.statusSuccess": "成功",
      };
    }
    return {};
  },
}));

// mock.module 必须先于被 mock 模块加载执行，静态导入会先求值导致拿不到 mock，故必须动态导入
const { default: AdminStatusPage } = await import("./page");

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
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

beforeEach(() => {
  mockGetSystemStatus.mockReset();
  mockGetSystemStatus.mockResolvedValue({ ok: true, data: STATUS_OK });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("AdminStatusPage（A11 系统运行状态）", () => {
  it("首次渲染显示骨架屏，探测完成后渲染状态卡片", async () => {
    let resolveLoad: (v: unknown) => void = () => {};
    mockGetSystemStatus.mockImplementation(() => {
      const { promise, resolve } = Promise.withResolvers<unknown>();
      resolveLoad = resolve;
      return promise;
    });
    const { container, unmount } = renderComponent(React.createElement(AdminStatusPage));
    expect(container.querySelector("[data-slot='skeleton']")).not.toBeNull();
    await act(async () => {
      resolveLoad({ ok: true, data: STATUS_OK });
    });
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("连通");
    expect(container.textContent).toContain("0.1.0");
    unmount();
  });

  it("渲染数据库、版本与缓存状态卡片", async () => {
    const { container, unmount } = renderComponent(React.createElement(AdminStatusPage));
    await act(async () => {});
    expect(container.textContent).toContain("连通");
    expect(container.textContent).toContain("3 ms");
    expect(container.textContent).toContain("0.1.0");
    expect(container.textContent).toContain("test");
    expect(container.textContent).toContain("1h 1m 1s");
    expect(container.textContent).toContain("已启用");
    expect(container.textContent).toContain("无持久缓存");
    expect(container.textContent).toContain("正常");
    unmount();
  });

  it("数据库断开时展示断开标签与异常整体状态", async () => {
    mockGetSystemStatus.mockResolvedValue({ ok: true, data: STATUS_DB_ERROR });
    const { container, unmount } = renderComponent(React.createElement(AdminStatusPage));
    await act(async () => {});
    expect(container.textContent).toContain("断开");
    expect(container.textContent).toContain("异常");
    unmount();
  });

  it("点击刷新重新探测：pending 态按钮禁用，完成后展示新数据", async () => {
    let resolveRefresh: (v: unknown) => void = () => {};
    mockGetSystemStatus.mockResolvedValueOnce({ ok: true, data: STATUS_OK }).mockImplementationOnce(() => {
      const { promise, resolve } = Promise.withResolvers<unknown>();
      resolveRefresh = resolve;
      return promise;
    });
    const { container, unmount } = renderComponent(React.createElement(AdminStatusPage));
    await act(async () => {});
    await act(async () => {
      findButton(container, "刷新").click();
    });
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
    const pendingBtn = findButton(container, "探测中…");
    expect(pendingBtn.disabled).toBe(true);
    await act(async () => {
      resolveRefresh({ ok: true, data: { ...STATUS_OK, version: "0.2.0" } });
    });
    expect(container.textContent).toContain("0.2.0");
    expect(findButton(container, "刷新").disabled).toBe(false);
    unmount();
  });

  it("探测失败展示错误态，点击重试后恢复", async () => {
    mockGetSystemStatus
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "状态获取失败，请重试" },
      })
      .mockResolvedValueOnce({ ok: true, data: STATUS_OK });
    const { container, unmount } = renderComponent(React.createElement(AdminStatusPage));
    await act(async () => {});
    expect(container.textContent).toContain("状态获取失败，请重试");
    await act(async () => {
      findButton(container, "重试").click();
    });
    await act(async () => {});
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("连通");
    unmount();
  });

  it("构建时间缺失时展示未知", async () => {
    mockGetSystemStatus.mockResolvedValue({
      ok: true,
      data: { ...STATUS_OK, buildTime: null },
    });
    const { container, unmount } = renderComponent(React.createElement(AdminStatusPage));
    await act(async () => {});
    expect(container.textContent).toContain("未知");
    unmount();
  });
});
