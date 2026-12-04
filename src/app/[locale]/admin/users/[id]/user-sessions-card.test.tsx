/// <reference lib="dom" />

/**
 * UserSessionsCard 测试。
 *
 * - 加载官方会话列表（含代登录徽章）
 * - 空列表 → 空态
 * - 点击吊销 → 确认 → 调用 revoke Server Action 并重新拉取
 * - 加载失败 → toast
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

const mockList = mock(async () => ({
  ok: true,
  data: [
    {
      id: "s1",
      ipAddress: "127.0.0.1",
      userAgent: "ua",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-08T00:00:00.000Z",
      impersonatedBy: "admin-1",
    },
  ],
}));
const mockRevoke = mock(async () => ({ ok: true, data: { success: true } }));
mock.module("@/actions/admin-user-sessions", () => ({
  adminListUserSessions: mockList,
  adminRevokeUserSession: mockRevoke,
}));

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    sessionsEmpty: "暂无会话记录",
    colIp: "IP",
    colUserAgent: "User-Agent",
    colSessionCreatedAt: "创建时间",
    colExpiresAt: "过期时间",
    colActions: "操作",
    revokeSession: "吊销会话",
    revokeSessionConfirmDesc: "该会话将立即失效",
    sessionRevoked: "会话已吊销",
    sessionRevokeFailed: "吊销会话失败",
    sessionImpersonated: "代登录",
    sessionsLoadFailed: "加载失败",
    confirm: "确认",
  }),
}));

// 简化确认弹窗（Radix AlertDialog 的委托事件在 happy-dom 不稳定）
mock.module("@/components/admin/list-layout", () => ({
  ConfirmDialog: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? React.createElement("button", { onClick: onConfirm, "data-testid": "confirm" }, "确认") : null,
}));

const mockToastError = mock((..._args: unknown[]) => {});
const mockToastSuccess = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

const { UserSessionsCard } = await import("./user-sessions-card");

let root: ReturnType<typeof createRoot> | undefined;

async function mount(userId = "u1") {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(React.createElement(UserSessionsCard, { userId }));
  });
  await act(async () => {});
  return container;
}

beforeEach(() => {
  mockList.mockClear();
  mockRevoke.mockClear();
  mockToastError.mockClear();
  mockToastSuccess.mockClear();
  mockList.mockResolvedValue({
    ok: true,
    data: [
      {
        id: "s1",
        ipAddress: "127.0.0.1",
        userAgent: "ua",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-01-08T00:00:00.000Z",
        impersonatedBy: "admin-1",
      },
    ],
  });
  document.body.innerHTML = "";
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = undefined;
});

describe("UserSessionsCard", () => {
  it("渲染会话行与代登录徽章", async () => {
    const container = await mount();
    expect(mockList).toHaveBeenCalledWith("u1");
    expect(container.textContent).toContain("127.0.0.1");
    expect(container.textContent).toContain("代登录");
    expect(container.textContent).not.toContain("session-token");
  });

  it("空列表 → 空态", async () => {
    mockList.mockResolvedValueOnce({ ok: true, data: [] });
    const container = await mount();
    expect(container.textContent).toContain("暂无会话记录");
  });

  it("点击吊销 → 确认后调用 revoke 并重新拉取", async () => {
    await mount();
    const revokeButton = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("吊销会话"),
    );
    expect(revokeButton).toBeDefined();
    act(() => revokeButton!.click());
    const confirm = document.body.querySelector('[data-testid="confirm"]');
    expect(confirm).toBeDefined();
    await act(async () => {
      confirm!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {});
    expect(mockRevoke).toHaveBeenCalledWith({ userId: "u1", sessionId: "s1" });
    expect(mockToastSuccess).toHaveBeenCalled();
    expect(mockList).toHaveBeenCalledTimes(2);
  });

  it("加载失败 → toast 错误", async () => {
    mockList.mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL_ERROR", message: "" } });
    await mount();
    expect(mockToastError).toHaveBeenCalled();
  });
});
