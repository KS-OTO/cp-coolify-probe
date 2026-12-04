/// <reference lib="dom" />

/**
 * SignOut 测试。
 *
 * - 挂载后调用 useSignOut.mutate 一次
 * - onSuccess/onError → navigate 到 sign-in（replace）
 * - 渲染居中 spinner；className 透传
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

const mockMutate = mock(() => {});
const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSignOut = mock(() => ({ mutate: mockMutate, isPending: false }));

let capturedOptions: {
  onSuccess?: () => void;
  onError?: () => void;
} = {};

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSignOut: mockUseSignOut,
}));

const { SignOut } = await import("./sign-out");

function renderSignOut(props?: { className?: string | undefined }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SignOut, props));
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
  mockMutate.mockReset();
  mockNavigate.mockReset();
  mockUseSignOut.mockReset();
  capturedOptions = {};
  mockUseSignOut.mockImplementation((_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutate: mockMutate, isPending: false };
  });
  mockUseAuth.mockReturnValue({
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    navigate: mockNavigate,
    viewPaths: { auth: { signIn: "sign-in" } },
  });
});

describe("SignOut", () => {
  it("挂载后调用 mutate 并渲染 spinner", () => {
    const { container, unmount } = renderSignOut();
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(container.querySelector('svg[aria-label="Loading"]')).not.toBeNull();
    unmount();
  });

  it("重复渲染（重新挂载）仍只调用一次", () => {
    const first = renderSignOut();
    first.unmount();
    const second = renderSignOut();
    expect(mockMutate).toHaveBeenCalledTimes(2);
    second.unmount();
  });

  it("onSuccess → navigate 到 sign-in（replace）", () => {
    const { unmount } = renderSignOut();
    act(() => {
      capturedOptions.onSuccess?.();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
    unmount();
  });

  it("onError → navigate 到 sign-in（replace）", () => {
    const { unmount } = renderSignOut();
    act(() => {
      capturedOptions.onError?.();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
    unmount();
  });

  it("className 透传到 spinner", () => {
    const { container, unmount } = renderSignOut({ className: "custom-class" });
    expect(container.querySelector('svg[aria-label="Loading"]')?.getAttribute("class")).toContain("custom-class");
    unmount();
  });
});
