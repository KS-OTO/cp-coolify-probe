/// <reference lib="dom" />

/**
 * SessionActions 测试。
 *
 * - hasOtherSessions=false → 「退出其它设备」按钮禁用
 * - 点击「退出其它设备」→ 确认对话框展示对应文案；确认 → revokeOtherSessions
 * - 点击「退出所有设备」→ 确认对话框展示对应文案；确认 → revokeSessions
 * - revokeOtherSessions onSuccess → toast 成功且关闭对话框
 * - revokeSessions onSuccess → navigate 到登录页（replace）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockToastSuccess = mock(() => {});
const mockNavigate = mock(() => {});
const mockRevokeOther = mock(() => {});
const mockRevokeSessions = mock(() => {});
const mockUseAuth = mock(() => ({}));

let capturedOtherOptions: { onSuccess?: () => void } = {};
let capturedAllOptions: { onSuccess?: () => void } = {};

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useRevokeOtherSessions: (_client: unknown, options?: { onSuccess?: () => void }) => {
    capturedOtherOptions = options ?? {};
    return { mutate: mockRevokeOther, isPending: false };
  },
  useRevokeSessions: (_client: unknown, options?: { onSuccess?: () => void }) => {
    capturedAllOptions = options ?? {};
    return { mutate: mockRevokeSessions, isPending: false };
  },
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mock(() => {}) },
}));

const { SessionActions } = await import("./session-actions");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    localization: {
      settings: {
        cancel: "取消",
        signOutEverywhere: "退出所有设备",
        signOutEverywhereDescription: "所有设备上的会话都将失效",
        signOutOtherDevices: "退出其它设备",
        signOutOtherDevicesDescription: "其它设备上的会话都将失效",
        signOutOtherDevicesSuccess: "其它设备已退出登录",
      },
    },
    navigate: mockNavigate,
    viewPaths: { auth: { signIn: "sign-in" } },
  };
}

function renderSessionActions(hasOtherSessions: boolean) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SessionActions, { hasOtherSessions }));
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

function findButton(scope: ParentNode, text: string) {
  return [...scope.querySelectorAll("button")].find((button) => button.textContent?.includes(text)) as
    | HTMLButtonElement
    | undefined;
}

function dialog() {
  return document.body.querySelector('[role="alertdialog"]');
}

beforeEach(() => {
  mockToastSuccess.mockReset();
  mockNavigate.mockReset();
  mockRevokeOther.mockReset();
  mockRevokeSessions.mockReset();
  mockUseAuth.mockReset();
  capturedOtherOptions = {};
  capturedAllOptions = {};
  mockUseAuth.mockReturnValue(defaultAuth());
});

describe("SessionActions", () => {
  it("hasOtherSessions=false → 退出其它设备按钮禁用，退出所有设备可用", () => {
    const { container, unmount } = renderSessionActions(false);
    const otherButton = findButton(container, "退出其它设备");
    const everywhereButton = findButton(container, "退出所有设备");
    expect(otherButton?.disabled).toBe(true);
    expect(everywhereButton?.disabled).toBe(false);
    unmount();
  });

  it("点击退出其它设备 → 确认后调用 revokeOtherSessions", () => {
    const { container, unmount } = renderSessionActions(true);
    act(() => {
      findButton(container, "退出其它设备")?.click();
    });
    expect(dialog()?.textContent).toContain("其它设备上的会话都将失效");
    act(() => {
      findButton(dialog() as ParentNode, "退出其它设备")?.click();
    });
    expect(mockRevokeOther).toHaveBeenCalledTimes(1);
    expect(mockRevokeSessions).not.toHaveBeenCalled();
    unmount();
  });

  it("revokeOtherSessions onSuccess → toast 成功并关闭对话框", () => {
    const { container, unmount } = renderSessionActions(true);
    act(() => {
      findButton(container, "退出其它设备")?.click();
    });
    act(() => {
      findButton(dialog() as ParentNode, "退出其它设备")?.click();
    });
    act(() => {
      capturedOtherOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("其它设备已退出登录");
    expect(dialog()).toBeNull();
    unmount();
  });

  it("点击退出所有设备 → 确认后调用 revokeSessions，onSuccess 跳转登录页", () => {
    const { container, unmount } = renderSessionActions(true);
    act(() => {
      findButton(container, "退出所有设备")?.click();
    });
    expect(dialog()?.textContent).toContain("所有设备上的会话都将失效");
    act(() => {
      findButton(dialog() as ParentNode, "退出所有设备")?.click();
    });
    expect(mockRevokeSessions).toHaveBeenCalledTimes(1);
    expect(mockRevokeOther).not.toHaveBeenCalled();
    act(() => {
      capturedAllOptions.onSuccess?.();
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
    unmount();
  });
});
