/// <reference lib="dom" />

/**
 * 受保护区客户端鉴权边界（ProtectedBoundary）行为契约（issue #73 + A-43/A-76）。
 *
 * 服务端 layout 守卫仅在整页加载 / RSC 请求时执行；会话中途死亡（登出 /
 * cookie 过期 / 他处登出 / 被封禁）后软导航仍可能渲染受保护外壳。本组件：
 *
 * - 挂载**不**失效会话查询（A-43：本请求的 layout 守卫刚完成 DB 实时裁决，
 *   挂载即信服务端；旧版每次导航一次 get-session 已废除）
 * - focus / visibilitychange（非 hidden）事件 → invalidate ["auth"] 强制重校验
 *   （他处登出/封禁的感知通道；本机显式登出由官方 useSignOut 驱动）
 * - pending：渲染骨架，不渲染 children、不跳转
 * - session null / banned：clear 用户态查询缓存（防同机串用户）→
 *   router.replace `/{locale}/auth/sign-in?redirectTo=<当前站内路径>`（A-76
 *   深链回跳）+ router.refresh()（清 RSC 缓存），不渲染 children
 * - session 有效：渲染 children，不触发跳转/清缓存
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（同 nav-user.test.tsx 先例）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockReplace = mock(() => {});
const mockRefresh = mock(() => {});
const mockInvalidate = mock(() => {});
const mockClear = mock(() => {});
let mockPathname = "/zh-CN/dashboard";
let mockSession: { data: unknown; isPending: boolean } = { data: null, isPending: false };

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: { id: "stub" } }),
  useSession: () => mockSession,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh }),
  usePathname: () => mockPathname,
}));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
}));
mock.module("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidate, clear: mockClear }),
}));

import { ProtectedBoundary } from "./protected-boundary";

/** 会话数据构造（与 better-auth get-session 返回同形：user 挂在顶层） */
function sessionWith(user: Record<string, unknown>): { data: unknown; isPending: boolean } {
  return { data: { user }, isPending: false };
}

afterEach(() => {
  document.body.innerHTML = "";
});

beforeEach(() => {
  mockReplace.mockReset();
  mockRefresh.mockReset();
  mockInvalidate.mockReset();
  mockClear.mockReset();
  mockPathname = "/zh-CN/dashboard";
  mockSession = { data: null, isPending: false };
});

function renderBoundary() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const makeElement = () =>
    React.createElement(
      ProtectedBoundary,
      null,
      React.createElement("div", { "data-testid": "protected-content" }, "后台内容"),
    );
  act(() => {
    root.render(makeElement());
  });
  return {
    container,
    protectedContent: () => container.querySelector('[data-testid="protected-content"]'),
    skeleton: () => container.querySelector('[data-testid="protected-boundary-skeleton"]'),
    rerender: () =>
      act(() => {
        root.render(makeElement());
      }),
    unmount: () => act(() => root.unmount()),
  };
}

describe("ProtectedBoundary（受保护区客户端鉴权边界）", () => {
  it("挂载不失效会话查询（A-43：挂载即信服务端请求级裁决）", () => {
    mockSession = sessionWith({ name: "张三", banned: false });
    const { unmount } = renderBoundary();
    expect(mockInvalidate).not.toHaveBeenCalled();
    unmount();
  });

  it("软导航（pathname 变化）不触发额外会话重取（A-43 核心负例）", () => {
    mockSession = sessionWith({ name: "张三", banned: false });
    const { rerender, unmount } = renderBoundary();
    mockPathname = "/zh-CN/dashboard/api-keys";
    act(() => {
      rerender();
    });
    expect(mockInvalidate).not.toHaveBeenCalled();
    unmount();
  });

  it("focus 事件 → 失效会话查询（他处登出/封禁的事件驱动感知）", () => {
    mockSession = sessionWith({ name: "张三", banned: false });
    const { unmount } = renderBoundary();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["auth"] });
    unmount();
  });

  it("visibilitychange（visible）失效；hidden 不发请求", () => {
    mockSession = sessionWith({ name: "张三", banned: false });
    const { unmount } = renderBoundary();
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mockInvalidate).toHaveBeenCalledTimes(1);

    const prev = Object.getOwnPropertyDescriptor(document, "visibilityState");
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mockInvalidate).toHaveBeenCalledTimes(1); // hidden 被拦截
    if (prev) Object.defineProperty(document, "visibilityState", prev);
    unmount();
  });

  it("卸载移除事件监听（无跨挂载泄漏触发）", () => {
    mockSession = sessionWith({ name: "张三", banned: false });
    const { unmount } = renderBoundary();
    unmount();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(mockInvalidate).not.toHaveBeenCalled();
  });

  it("session null：clear 缓存 + replace 登录页（带站内 redirectTo）+ refresh，不渲染 children", () => {
    mockSession = { data: null, isPending: false };
    const { protectedContent, unmount } = renderBoundary();
    expect(mockClear).toHaveBeenCalledTimes(1); // 登出后用户态查询缓存清理
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fdashboard");
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(protectedContent()).toBeNull();
    unmount();
  });

  it("user.banned=true（session 仍存在）：同样 clear + replace + refresh", () => {
    mockSession = sessionWith({ name: "李四", banned: true });
    const { protectedContent, unmount } = renderBoundary();
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/auth/sign-in?redirectTo=%2Fzh-CN%2Fdashboard");
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(protectedContent()).toBeNull();
    unmount();
  });

  it("pending：渲染固定骨架，不渲染 children，不触发跳转", () => {
    mockSession = { data: null, isPending: true };
    const { container, protectedContent, skeleton, unmount } = renderBoundary();
    expect(skeleton()).not.toBeNull();
    expect(protectedContent()).toBeNull();
    expect(container.textContent).not.toContain("后台内容");
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    unmount();
  });

  it("session 存在且未封禁：渲染 children，不触发跳转/清缓存", () => {
    mockSession = sessionWith({ name: "张三", email: "zhang@example.com", banned: false });
    const { protectedContent, skeleton, unmount } = renderBoundary();
    expect(protectedContent()).not.toBeNull();
    expect(skeleton()).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(mockClear).not.toHaveBeenCalled();
    unmount();
  });

  it("user 无 banned 字段（客户端类型窄化）：视为未封禁，渲染 children", () => {
    mockSession = sessionWith({ name: "王五", email: "wang@example.com" });
    const { protectedContent, unmount } = renderBoundary();
    expect(protectedContent()).not.toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    unmount();
  });
});
