/// <reference lib="dom" />

/**
 * ProviderButton 测试。
 *
 * - full/name/icon 三种 display 文案
 * - 点击 → useSignInSocial.mutate({ provider, callbackURL })
 * - view=signUp 时不渲染 LastUsedBadge
 * - 全局 isMutating > 0 时按钮禁用；自身 isPending 时显示 spinner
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

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockMutate = mock(() => {});
const mockPopupMutate = mock(() => {});
const mockResetFetchOptions = mock(() => {});
const mockUseIsMutating = mock(() => 0);
const mockUseSignInSocial = mock(() => ({ mutate: mockMutate, isPending: false }));
const mockUseSignInOAuthPopup = mock(() => ({ mutate: mockPopupMutate, isPending: false }));
const mockUseAuth = mock(() => ({}));

mock.module("@tanstack/react-query", () => ({
  useIsMutating: mockUseIsMutating,
}));

// 仅关注 ProviderButton 的渲染条件；徽标样式与文案由 last-used-badge.test 覆盖
mock.module("./last-login-method/last-used-badge", () => ({
  LastUsedBadge: () => React.createElement("span", { "data-slot": "badge" }, "最近使用"),
}));

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useFetchOptions: () => ({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
  }),
  useSignInSocial: mockUseSignInSocial,
  useSignInOAuthPopup: mockUseSignInOAuthPopup,
  renderProviderIcon: () => React.createElement("svg", { "data-testid": "provider-icon" }),
}));

const { ProviderButton } = await import("./provider-button");

function renderButton(props: {
  provider: string;
  display?: "full" | "name" | "icon";
  view?: string;
  className?: string | undefined;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ProviderButton, props));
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
  mockPopupMutate.mockReset();
  mockResetFetchOptions.mockReset();
  mockUseIsMutating.mockReset();
  mockUseIsMutating.mockReturnValue(0);
  mockUseSignInSocial.mockReset();
  mockUseSignInSocial.mockReturnValue({ mutate: mockMutate, isPending: false });
  mockUseSignInOAuthPopup.mockReset();
  mockUseSignInOAuthPopup.mockReturnValue({ mutate: mockPopupMutate, isPending: false });
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({
    authClient: { id: "client" },
    baseURL: "http://localhost:3000",
    localization: { auth: { continueWith: "继续使用 {{provider}} 登录" } },
    redirectTo: "/dashboard",
  });
});

describe("ProviderButton", () => {
  it("display=full → 完整文案并渲染 provider 图标", () => {
    const { container, unmount } = renderButton({ provider: "google" });
    expect(container.querySelector('[data-slot="button"]')?.textContent).toContain("继续使用 Google 登录");
    expect(container.querySelector('[data-testid="provider-icon"]')).not.toBeNull();
    unmount();
  });

  it("display=name → 仅提供商名称", () => {
    const { container, unmount } = renderButton({ provider: "google", display: "name" });
    expect(container.textContent).toContain("Google");
    unmount();
  });

  it("display=icon → sr-only 名称", () => {
    const { container, unmount } = renderButton({ provider: "google", display: "icon" });
    expect(container.querySelector("span.sr-only")?.textContent).toBe("Google");
    unmount();
  });

  it("点击 → signInSocial({ provider, callbackURL })", () => {
    const { container, unmount } = renderButton({ provider: "google" });
    const button = container.querySelector('[data-slot="button"]') as HTMLButtonElement;
    act(() => {
      button.click();
    });
    expect(mockMutate).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "http://localhost:3000/dashboard",
      fetchOptions: { headers: { "x-test": "1" } },
    });
    unmount();
  });

  it("匹配最近登录方式且 view=signIn → 渲染 LastUsedBadge", () => {
    const { container, unmount } = renderButton({ provider: "google" });
    expect(container.querySelector('[data-slot="badge"]')?.textContent).toBe("最近使用");
    unmount();
  });

  it("view=signUp → 不渲染 LastUsedBadge", () => {
    const { container, unmount } = renderButton({ provider: "google", view: "signUp" });
    expect(container.querySelector('[data-slot="badge"]')).toBeNull();
    unmount();
  });

  it("全局 signIn/signUp mutating > 0 → 按钮禁用", () => {
    mockUseIsMutating.mockReturnValue(1);
    const { container, unmount } = renderButton({ provider: "google" });
    const button = container.querySelector('[data-slot="button"]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    unmount();
  });

  it("自身 isPending → 渲染 spinner", () => {
    mockUseSignInSocial.mockReturnValue({ mutate: mockMutate, isPending: true });
    const { container, unmount } = renderButton({ provider: "google" });
    expect(container.querySelector('svg[aria-label="Loading"]')).not.toBeNull();
    unmount();
  });
});
