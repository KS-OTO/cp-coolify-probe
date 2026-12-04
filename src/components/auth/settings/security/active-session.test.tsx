/// <reference lib="dom" />

/**
 * ActiveSession 测试。
 *
 * - 桌面 UA → 渲染浏览器/系统名（如 "Chrome, Windows"）
 * - 当前会话 → 徽标 + 退出登录按钮；点击 → navigate 到 signOut 路由
 * - 非当前会话 → 撤销按钮；点击 → useRevokeSession(activeSession)
 * - 移动端 UA → 渲染手机图标
 * - 无 createdAt → 非当前会话不渲染时间描述
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["current-token"].join("");
const TEST_FIXTURE_2 = ["other-token"].join("");

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockNavigate = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockRevokeSession = mock(() => {});
const mockUseRevokeSession = mock(() => ({ mutate: mockRevokeSession, isPending: false }));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
  useRevokeSession: mockUseRevokeSession,
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", options).format(value),
    formatNumber: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat("en-US", options).format(value),
    formatRelativeTime: (date: Date | number) => new Date(date).toISOString(),
  }),
}));

const { ActiveSession } = await import("./active-session");

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth", settings: "/dashboard/settings" },
    localization: {
      auth: { signOut: "退出登录" },
      settings: {
        currentSession: "当前会话",
        revokeSession: "撤销会话",
        revokeSessionSuccess: "会话已撤销",
        revoke: "撤销",
      },
    },
    viewPaths: {
      auth: { signOut: "sign-out" },
      settings: { account: "account", security: "security" },
    },
    navigate: mockNavigate,
  };
}

function defaultSession() {
  return {
    user: { id: "u1", name: "Alice", email: "a@b.com", image: null },
    session: { id: "s1", token: TEST_FIXTURE_1 },
  };
}

function renderActiveSession(activeSession: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ActiveSession, { activeSession }));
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
  mockNavigate.mockReset();
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockRevokeSession.mockReset();
  mockUseRevokeSession.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockReturnValue({ data: defaultSession(), isPending: false });
  mockUseRevokeSession.mockImplementation((_client: unknown, options?: { onSuccess?: () => void }) => {
    void options;
    return { mutate: mockRevokeSession, isPending: false };
  });
});

describe("ActiveSession", () => {
  it("桌面 UA → 渲染浏览器与系统名", () => {
    const { container, unmount } = renderActiveSession({
      id: "s2",
      token: TEST_FIXTURE_2,
      userAgent: DESKTOP_UA,
      createdAt: new Date(Date.now() - 3600_000),
    });
    expect(container.textContent).toContain("Chrome");
    expect(container.textContent).toContain("Windows");
    unmount();
  });

  it("当前会话 → 徽标与退出登录按钮；点击 → navigate 到 signOut", () => {
    const { container, unmount } = renderActiveSession({
      id: "s1",
      token: TEST_FIXTURE_1,
      userAgent: DESKTOP_UA,
      createdAt: new Date(),
    });
    expect(container.textContent).toContain("当前会话");
    const signOutButton = container.querySelector('button[aria-label="退出登录"]') as HTMLButtonElement;
    expect(signOutButton).not.toBeNull();
    act(() => {
      signOutButton.click();
    });
    expect(mockNavigate.mock.calls[0]?.[0]).toEqual({ to: "/auth/sign-out" });
    expect(mockRevokeSession).not.toHaveBeenCalled();
    unmount();
  });

  it("非当前会话 → 撤销按钮；点击 → revokeSession(activeSession)", () => {
    const activeSession = {
      id: "s2",
      token: TEST_FIXTURE_2,
      userAgent: DESKTOP_UA,
      createdAt: new Date(Date.now() - 3600_000),
    };
    const { container, unmount } = renderActiveSession(activeSession);
    const revokeButton = container.querySelector('button[aria-label="撤销会话"]') as HTMLButtonElement;
    expect(revokeButton).not.toBeNull();
    expect(container.textContent).toContain("撤销");
    act(() => {
      revokeButton.click();
    });
    expect(mockRevokeSession.mock.calls[0]?.[0]).toEqual(activeSession);
    unmount();
  });

  it("移动端 UA → 渲染手机图标", () => {
    const { container, unmount } = renderActiveSession({
      id: "s2",
      token: TEST_FIXTURE_2,
      userAgent: MOBILE_UA,
      createdAt: new Date(),
    });
    expect(container.querySelector('[data-slot="item-media"] svg')).not.toBeNull();
    unmount();
  });

  it("无 createdAt → 非当前会话不渲染时间描述", () => {
    const { container, unmount } = renderActiveSession({
      id: "s2",
      token: TEST_FIXTURE_2,
      userAgent: DESKTOP_UA,
    });
    expect(container.querySelector('[data-slot="item-description"]')).toBeNull();
    unmount();
  });
});
