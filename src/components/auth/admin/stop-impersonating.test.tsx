/// <reference lib="dom" />

/**
 * StopImpersonating 提示条测试。
 *
 * - 普通会话（无 impersonatedBy）/未登录 → 零渲染
 * - 代登录会话 → 渲染三语提示条，点击按钮调用官方 useStopImpersonating
 * - 成功回调 → toast + 跳转控制台（带 locale 前缀）
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

let sessionData: unknown = null;
const mockMutate = mock((..._args: unknown[]) => {});
let lastMutationOptions: { onSuccess?: () => void; onError?: () => void } | undefined;
const mockStopImpersonating = mock((..._args: unknown[]) => ({
  mutate: mockMutate,
  isPending: false,
}));

mock.module("@better-auth-ui/react", () => ({
  useSession: () => ({ data: sessionData }),
}));
mock.module("@better-auth-ui/react/plugins/admin", () => ({
  useStopImpersonating: (_client: unknown, options: typeof lastMutationOptions) => {
    lastMutationOptions = options;
    return mockStopImpersonating();
  },
}));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () => ({
    banner: "你正以该用户的身份浏览（管理员代登录会话）",
    stopImpersonating: "结束代登录",
    stopped: "已结束代登录",
    stopFailed: "结束代登录失败",
  }),
}));
const mockReplace = mock((..._args: unknown[]) => {});
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mock(() => {}), refresh: mock(() => {}) }),
}));
mock.module("sonner", () => ({
  toast: { success: mock(() => {}), error: mock(() => {}) },
}));
mock.module("@/lib/auth/client", () => ({ authClient: { id: "client-stub" } }));

const { StopImpersonating } = await import("./stop-impersonating");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(StopImpersonating)));
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  sessionData = null;
  mockMutate.mockClear();
  mockReplace.mockClear();
  lastMutationOptions = undefined;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("StopImpersonating", () => {
  it("未登录 / 普通会话 → 不渲染提示条", () => {
    const first = render();
    expect(first.container.textContent).toBe("");
    first.unmount();

    sessionData = { session: { id: "s1", impersonatedBy: undefined } };
    const second = render();
    expect(second.container.textContent).toBe("");
    second.unmount();

    sessionData = { session: { id: "s1", impersonatedBy: "" } };
    const third = render();
    expect(third.container.textContent).toBe("");
    third.unmount();
  });

  it("代登录会话 → 渲染提示条，点击调用官方 mutation", () => {
    sessionData = { session: { id: "s1", impersonatedBy: "admin-1" } };
    const { container, unmount } = render();
    expect(container.textContent).toContain("管理员代登录会话");
    const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("结束代登录"));
    expect(button).toBeDefined();
    const propsKey = Object.keys(button!).find((k) => k.startsWith("__reactProps"));
    const props = (button as unknown as Record<string, Record<string, unknown>>)[propsKey ?? ""];
    act(() => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    expect(mockMutate).toHaveBeenCalled();
    unmount();
  });

  it("成功回调 → 跳转控制台（locale 前缀）", () => {
    sessionData = { session: { id: "s1", impersonatedBy: "admin-1" } };
    const { unmount } = render();
    act(() => {
      lastMutationOptions?.onSuccess?.();
    });
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/dashboard");
    unmount();
  });
});
