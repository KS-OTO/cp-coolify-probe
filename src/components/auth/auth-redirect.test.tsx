/// <reference lib="dom" />

/**
 * AuthRedirect 测试。
 *
 * - 未登录 → 通过 getAuthRedirectAction 解析到 sign-in 视图并 location.replace
 * - 已登录 → 跳转回 redirectTo 目标
 * - isPending 时不跳转；spinner 渲染
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockReplace = mock(() => {});
const mockSession = mock(() => ({ data: null, isPending: false }));
const mockAuthClient = { id: "auth-client-stub" };

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({
    authClient: mockAuthClient,
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
  }),
  useSession: mockSession,
}));

const { AuthRedirect } = await import("./auth-redirect");

function renderRedirect(props?: { className?: string | undefined }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AuthRedirect, props));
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

beforeEach(() => {
  mockReplace.mockReset();
  mockSession.mockReset();
  mockSession.mockReturnValue({ data: null, isPending: false });
  window.history.replaceState({}, "", "/auth/callback?redirectTo=%2Fdashboard");
  // happy-dom 的 location.replace 会触发真实导航，替换为 stub
  (window.location as { replace?: unknown }).replace = mockReplace as unknown;
});

describe("AuthRedirect", () => {
  it("未登录 → replace 到 sign-in 视图（保留 redirectTo 查询）", () => {
    const { unmount } = renderRedirect();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    const to = mockReplace.mock.calls[0]?.[0] as string;
    expect(to).toContain("/auth/sign-in");
    expect(to).toContain("redirectTo=");
    unmount();
  });

  it("已登录 → replace 到 redirectTo 目标", () => {
    mockSession.mockReturnValue({ data: { user: { id: "u1" } }, isPending: false });
    const { unmount } = renderRedirect();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace.mock.calls[0]?.[0]).toBe("/dashboard");
    unmount();
  });

  it("session 加载中 → 不触发跳转", () => {
    mockSession.mockReturnValue({ data: null, isPending: true });
    const { unmount } = renderRedirect();
    expect(mockReplace).not.toHaveBeenCalled();
    unmount();
  });

  it("渲染居中的 spinner", () => {
    const { container, unmount } = renderRedirect();
    expect(container.querySelector('svg[aria-label="Loading"]')).not.toBeNull();
    unmount();
  });
});
