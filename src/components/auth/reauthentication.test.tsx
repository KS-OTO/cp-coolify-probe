/// <reference lib="dom" />

/**
 * Reauthentication 测试。
 *
 * - ReauthenticationAction：标题/描述/操作按钮；showTitle=false 隐藏标题
 * - 点击 → signOut.mutate；成功后导航到带 reauthenticate=true 的登录 URL
 * - 登出进行中 → 按钮禁用并显示 Spinner
 * - ReauthenticationNotice：仅在 reauthenticate=true 的登录页渲染提示
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

const mockMutate = mock((_vars?: unknown, _options?: { onSuccess?: () => void }) => {});
const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSignOut = mock(() => ({ mutate: mockMutate, isPending: false }));

let capturedMutateOptions: { onSuccess?: () => void } = {};

mock.module("@better-auth-ui/react", () => ({
  // 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
  ...realAuthUi,
  useAuth: mockUseAuth,
  useSignOut: mockUseSignOut,
}));

const { ReauthenticationAction, ReauthenticationNotice } = await import("./reauthentication");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
    navigate: mockNavigate,
    localization: {
      settings: {
        reauthenticationTitle: "重新验证",
        reauthenticationDescription: "请重新登录以验证身份后继续。",
        reauthenticationAction: "重新登录",
      },
    },
  };
}

function render(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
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

function setLocation(url: string) {
  window.history.replaceState({}, "", url);
}

beforeEach(() => {
  setLocation("/");
  mockMutate.mockReset();
  mockNavigate.mockReset();
  capturedMutateOptions = {};
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSignOut.mockReset();
  mockUseSignOut.mockImplementation(() => ({
    mutate: (vars: unknown, options?: { onSuccess?: () => void }) => {
      mockMutate(vars, options);
      capturedMutateOptions = options ?? {};
    },
    isPending: false,
  }));
});

describe("ReauthenticationAction", () => {
  it("渲染标题、描述与操作按钮", () => {
    const { container, unmount } = render(React.createElement(ReauthenticationAction));
    expect(container.textContent).toContain("重新验证");
    expect(container.textContent).toContain("请重新登录以验证身份后继续。");
    expect(container.querySelector("button")?.textContent).toContain("重新登录");
    unmount();
  });

  it("showTitle=false → 仅渲染描述与按钮", () => {
    const { container, unmount } = render(React.createElement(ReauthenticationAction, { showTitle: false }));
    expect(container.querySelector("h3")).toBeNull();
    expect(container.textContent).toContain("请重新登录以验证身份后继续。");
    unmount();
  });

  it("点击 → signOut.mutate 并接收 onSuccess 回调", () => {
    const { container, unmount } = render(React.createElement(ReauthenticationAction));
    const button = container.querySelector("button") as HTMLButtonElement;
    act(() => {
      button.click();
    });
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0]?.[0]).toBeUndefined();
    expect(typeof capturedMutateOptions.onSuccess).toBe("function");
    unmount();
  });

  it("登出成功 → 导航到携带 reauthenticate=true 的登录 URL", () => {
    const { container, unmount } = render(React.createElement(ReauthenticationAction));
    act(() => {
      (container.querySelector("button") as HTMLButtonElement).click();
    });
    act(() => {
      capturedMutateOptions.onSuccess?.();
    });
    expect(mockNavigate).toHaveBeenCalledWith({
      to: "/auth/sign-in?reauthenticate=true&redirectTo=%2F",
    });
    unmount();
  });

  it("登出进行中 → 按钮禁用并显示 Spinner", () => {
    mockUseSignOut.mockReturnValue({ mutate: mockMutate, isPending: true });
    const { container, unmount } = render(React.createElement(ReauthenticationAction));
    const button = container.querySelector("button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(container.querySelector('svg[aria-label="Loading"]')).not.toBeNull();
    unmount();
  });
});

describe("ReauthenticationNotice", () => {
  it("reauthenticate=true 的登录页 → 渲染提示", () => {
    setLocation("/auth/sign-in?reauthenticate=true");
    const { container, unmount } = render(React.createElement(ReauthenticationNotice));
    expect(container.textContent).toContain("重新验证");
    expect(container.textContent).toContain("请重新登录以验证身份后继续。");
    unmount();
  });

  it("普通页面 → 不渲染提示", () => {
    setLocation("/dashboard");
    const { container, unmount } = render(React.createElement(ReauthenticationNotice));
    expect(container.innerHTML).toBe("");
    unmount();
  });

  it("登录页但缺少 reauthenticate 参数 → 不渲染提示", () => {
    setLocation("/auth/sign-in");
    const { container, unmount } = render(React.createElement(ReauthenticationNotice));
    expect(container.innerHTML).toBe("");
    unmount();
  });
});
