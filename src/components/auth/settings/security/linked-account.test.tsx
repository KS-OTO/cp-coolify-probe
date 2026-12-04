/// <reference lib="dom" />

/**
 * LinkedAccount 测试。
 *
 * - 已关联账号行：渲染提供商名称 + 账号展示名（accountInfo 兜底链）+ 解绑按钮
 * - 点击解绑 → useUnlinkAccount({ providerId })
 * - 未关联行：渲染关联按钮；点击 → useLinkSocial({ provider, callbackURL })
 * - accountInfo 加载中 → 描述区渲染骨架
 * - 无 account 时 useAccountInfo 以 accountId=undefined 查询
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseAccountInfo = mock(() => ({}));
const mockLinkSocial = mock(() => {});
const mockUseLinkSocial = mock(() => ({ mutate: mockLinkSocial, isPending: false }));
const mockUnlinkAccount = mock(() => {});
const mockUseUnlinkAccount = mock(() => ({ mutate: mockUnlinkAccount, isPending: false }));

let capturedAccountInfoQuery: { query?: { accountId?: string } } = {};

import * as authUi from "@better-auth-ui/react";

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useAccountInfo: mockUseAccountInfo,
  useLinkSocial: mockUseLinkSocial,
  useUnlinkAccount: mockUseUnlinkAccount,
}));

mock.module("../../reauthentication", () => ({
  ReauthenticationAction: () => React.createElement("div", { "data-testid": "reauthentication-action" }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const { LinkedAccount } = await import("./linked-account");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    baseURL: "http://localhost:3000",
    localization: {
      settings: {
        accountUnlinked: "账号已解除关联",
        unlinkProvider: "解除关联 {{provider}}",
        linkProvider: "关联 {{provider}}",
        link: "关联",
      },
    },
  };
}

type LinkedAccountProps = {
  account?: { id: string; accountId: string; providerId: string };
  provider: string;
};

function renderLinkedAccount(props: LinkedAccountProps) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(LinkedAccount, props));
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
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockUseAuth.mockReset();
  mockUseAccountInfo.mockReset();
  mockLinkSocial.mockReset();
  mockUseLinkSocial.mockReset();
  mockUnlinkAccount.mockReset();
  mockUseUnlinkAccount.mockReset();
  capturedAccountInfoQuery = {};
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAccountInfo.mockImplementation((_client: unknown, options?: { query?: { accountId?: string } }) => {
    capturedAccountInfoQuery = options ?? {};
    return { data: undefined, isPending: false };
  });
  mockUseLinkSocial.mockImplementation(() => ({
    mutate: mockLinkSocial,
    isPending: false,
  }));
  mockUseUnlinkAccount.mockImplementation(() => ({
    mutate: mockUnlinkAccount,
    isPending: false,
    error: undefined,
    reset: mock(() => {}),
  }));
});

describe("LinkedAccount", () => {
  it("已关联账号 → 渲染提供商名与账号展示名（兜底 accountId）", () => {
    const { container, unmount } = renderLinkedAccount({
      account: { id: "g1", accountId: "gh-1", providerId: "github" },
      provider: "github",
    });
    expect(container.textContent).toContain("GitHub");
    expect(container.textContent).toContain("gh-1");
    expect(container.querySelector('[data-slot="item-media"] svg')).not.toBeNull();
    expect(capturedAccountInfoQuery.query?.accountId).toBe("g1");
    unmount();
  });

  it("accountInfo 返回 login → 展示 login", () => {
    mockUseAccountInfo.mockImplementation(() => ({
      data: { data: { login: "octocat" } },
      isPending: false,
    }));
    const { container, unmount } = renderLinkedAccount({
      account: { id: "g1", accountId: "gh-1", providerId: "github" },
      provider: "github",
    });
    expect(container.textContent).toContain("octocat");
    unmount();
  });

  it("accountInfo 加载中 → 描述区渲染骨架", () => {
    mockUseAccountInfo.mockImplementation(() => ({ data: undefined, isPending: true }));
    const { container, unmount } = renderLinkedAccount({
      account: { id: "g1", accountId: "gh-1", providerId: "github" },
      provider: "github",
    });
    expect(container.querySelector('[data-slot="item-description"]')).toBeNull();
    expect(container.querySelector("[data-slot=item] .animate-pulse")).not.toBeNull();
    unmount();
  });

  it("点击解绑 → unlinkAccount({ accountId })（以 account.id 定位）", () => {
    const { container, unmount } = renderLinkedAccount({
      account: { id: "g1", accountId: "gh-1", providerId: "github" },
      provider: "github",
    });
    const unlinkButton = container.querySelector('button[aria-label="解除关联 GitHub"]') as HTMLButtonElement;
    expect(unlinkButton).not.toBeNull();
    act(() => {
      unlinkButton.click();
    });
    expect(mockUnlinkAccount.mock.calls[0]?.[0]).toEqual({ accountId: "g1" });
    unmount();
  });

  it("解绑成功（onSuccess）→ toast.success(accountUnlinked)", () => {
    let capturedUnlinkOptions: { onSuccess?: () => void } = {};
    mockUseUnlinkAccount.mockImplementation((_client: unknown, options?: { onSuccess?: () => void }) => {
      capturedUnlinkOptions = options ?? {};
      return { mutate: mockUnlinkAccount, isPending: false, error: undefined, reset: mock(() => {}) };
    });
    const { container, unmount } = renderLinkedAccount({
      account: { id: "g1", accountId: "gh-1", providerId: "github" },
      provider: "github",
    });
    const unlinkButton = container.querySelector('button[aria-label="解除关联 GitHub"]') as HTMLButtonElement;
    act(() => {
      unlinkButton.click();
    });
    expect(capturedUnlinkOptions.onSuccess).toBeDefined();
    act(() => {
      capturedUnlinkOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("账号已解除关联");
    unmount();
  });

  it("未关联行 → 渲染关联按钮；点击 → linkSocial({ provider, callbackURL })", () => {
    const { container, unmount } = renderLinkedAccount({ provider: "google" });
    expect(container.textContent).toContain("关联 Google");
    expect(container.textContent).not.toContain("gh-1");
    const linkButton = container.querySelector('button[aria-label="关联 Google"]') as HTMLButtonElement;
    expect(linkButton).not.toBeNull();
    act(() => {
      linkButton.click();
    });
    expect(mockLinkSocial.mock.calls[0]?.[0]).toEqual({
      provider: "google",
      callbackURL: "http://localhost:3000/",
    });
    unmount();
  });

  it("解绑返回需要重新认证 → 展示重新认证操作而非 toast 报错", () => {
    mockUseUnlinkAccount.mockReturnValue({
      mutate: mockUnlinkAccount,
      isPending: false,
      error: { code: "SESSION_NOT_FRESH" },
      reset: mock(() => {}),
    });
    const { unmount } = renderLinkedAccount({
      account: { id: "g1", accountId: "gh-1", providerId: "github" },
      provider: "github",
    });
    expect(document.body.querySelector('[data-testid="reauthentication-action"]')).not.toBeNull();
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });
});
