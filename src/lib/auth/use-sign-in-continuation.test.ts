/// <reference lib="dom" />

/**
 * useSignInContinuation hook 测试（src/lib/auth/use-sign-in-continuation.ts）
 *
 * - 普通登录成功 → navigate 到 redirectTo
 * - twoFactorRedirect 载荷 → 保存方法名并导航到 twoFactor 视图（redirectTo 随 query 传递）
 * - 无 twoFactor 插件路径时 → 直接 navigate 到 redirectTo
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useEffect } from "react";

import { createRoot } from "react-dom/client";

const mockNavigate = mock();
const mockUseAuth = mock(() => ({
  basePaths: { auth: "/auth" },
  navigate: mockNavigate,
  plugins: [],
  redirectTo: "/dashboard",
}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
}));

const { useSignInContinuation } = await import("./use-sign-in-continuation");
const { TWO_FACTOR_METHODS_STORAGE_KEY } = await import("./two-factor-methods");

function renderHook() {
  let continuation: ((data: unknown) => void) | null = null;
  // 合规捕获：effect 中上报 hook 结果（React Compiler 禁止渲染期写外部变量）
  function Probe({ onResult }: { onResult: (value: (data: unknown) => void) => void }) {
    const value = useSignInContinuation();
    useEffect(() => {
      onResult(value);
    });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(Probe, {
        onResult: (value) => {
          continuation = value;
        },
      }),
    );
  });
  return {
    getCallback: () => continuation,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  sessionStorage.clear();
  mockUseAuth.mockReturnValue({
    basePaths: { auth: "/auth" },
    navigate: mockNavigate,
    plugins: [],
    redirectTo: "/dashboard",
  });
});

describe("useSignInContinuation（登录后路由决策）", () => {
  it("普通登录成功 → navigate 到 redirectTo", () => {
    const { getCallback, unmount } = renderHook();
    act(() => {
      getCallback()?.({ user: { id: "u1" } });
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });
    unmount();
  });

  it("twoFactorRedirect 且安装 twoFactor 插件 → 保存方法并导航到 challenge 视图", () => {
    mockUseAuth.mockReturnValue({
      basePaths: { auth: "/auth" },
      navigate: mockNavigate,
      plugins: [
        {
          id: "twoFactor",
          viewPaths: { auth: { twoFactor: "two-factor" } },
        },
      ],
      redirectTo: "/dashboard",
    });

    const { getCallback, unmount } = renderHook();
    act(() => {
      getCallback()?.({ twoFactorRedirect: true, twoFactorMethods: ["totp", "sms"] });
    });
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/auth/two-factor?redirectTo=%2Fdashboard",
    });
    expect(sessionStorage.getItem(TWO_FACTOR_METHODS_STORAGE_KEY)).toBe('["totp"]');
    unmount();
  });

  it("twoFactorRedirect 但未安装 twoFactor 插件 → 直接导航到 redirectTo", () => {
    const { getCallback, unmount } = renderHook();
    act(() => {
      getCallback()?.({ twoFactorRedirect: true });
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });
    unmount();
  });

  it("非重定向载荷（含 twoFactorRedirect=false）→ 正常导航", () => {
    const { getCallback, unmount } = renderHook();
    act(() => {
      getCallback()?.({ twoFactorRedirect: false });
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });
    unmount();
  });
});
