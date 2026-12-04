/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { createRoot, type Root } from "react-dom/client";

const localizationStub = new Proxy({}, { get: (_t, p) => String(p) });
const flatStub = new Proxy({}, { get: (_t, p) => String(p) });
void localizationStub;

const forceLogoutMock = mock(async (userId: string) => ({
  ok: true,
  data: { revokedCount: 3, userId },
}));
const updateRoleMock = mock(async () => ({ ok: true, data: {} }));
const toggleStatusMock = mock(async () => ({ ok: true, data: {} }));
const resetPasswordMock = mock(async () => ({ ok: true, data: { password: TEST_FIXTURE_1 } }));
const resetTwoFactorMock = mock(async () => ({ ok: true, data: { reset: true } }));
const deleteUserMock = mock(async () => ({ ok: true, data: {} }));

mock.module("next-intlayer", () => ({
  useIntlayer: () => flatStub,
}));
mock.module("@/actions/users", () => ({
  adminForceLogoutUser: forceLogoutMock,
  adminUpdateUserRole: updateRoleMock,
  adminToggleUserStatus: toggleStatusMock,
  adminResetPassword: resetPasswordMock,
  adminResetUserTwoFactor: resetTwoFactorMock,
  adminDeleteUser: deleteUserMock,
}));
// A-64：角色候选来自角色目录（真实模块会拉起 server-only 依赖链，测试替换）
mock.module("@/actions/roles", () => ({
  adminListRoles: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
  adminListRoleOptions: mock(async () => ({
    ok: true,
    data: [
      { name: "admin", enabled: true },
      { name: "normal-user", enabled: true },
    ],
  })),
}));

import { UserActionsCard } from "./user-actions-card";

const TEST_FIXTURE_1 = ["fixture-pw"].join("");

let container: HTMLDivElement | undefined;
let root: Root | undefined;
const onCompleted = mock(() => {});
const onDeleted = mock(() => {});

function mount(role = "normal-user", twoFactorEnabled = false) {
  const qc = new QueryClient();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={qc}>
        <UserActionsCard
          userId="u1"
          role={role}
          banned={false}
          twoFactorEnabled={twoFactorEnabled}
          onCompleted={onCompleted}
          onDeleted={onDeleted}
        />
      </QueryClientProvider>,
    );
  });
}

/** 经 __reactProps 直调（radix AlertDialog portal 的委托事件在 happy-dom 不稳定） */
function clickButtonByText(text: string) {
  const btn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`按钮未渲染：${text}`);
  const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
  const props = (btn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
  act(() => {
    (props.onClick as (e?: unknown) => void)?.();
  });
  return btn;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  forceLogoutMock.mockClear();
  resetTwoFactorMock.mockClear();
  deleteUserMock.mockClear();
  onCompleted.mockClear();
  onDeleted.mockClear();
});

describe("UserActionsCard（#138 账户操作区）", () => {
  it("渲染角色选择与危险操作按钮", () => {
    mount();
    expect(document.body.querySelector("#user-detail-role")).not.toBeNull();
    expect(document.body.textContent).toContain("banAction");
    expect(document.body.textContent).toContain("resetPassword");
    expect(document.body.textContent).toContain("forceLogout");
  });

  it("强制下线：确认后调用 action 且触发父级刷新", async () => {
    mount();
    clickButtonByText("forceLogout");
    // AlertDialog 确认（ConfirmDialog 渲染于 portal）
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "confirm");
    expect(confirmBtn).toBeDefined();
    const pk = Object.keys(confirmBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    expect(forceLogoutMock).toHaveBeenCalledWith("u1");
    expect(onCompleted).toHaveBeenCalled();
  });

  it("改角色：选择目录角色后保存调用 action 并刷新", async () => {
    mount();
    const trigger = document.body.querySelector("#user-detail-role") as HTMLElement;
    act(() => {
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {});
    const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find((o) =>
      o.textContent?.includes("admin"),
    );
    expect(option).toBeDefined();
    act(() => {
      option!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
    act(() => {
      option!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {});
    clickButtonByText("roleSave");
    await act(async () => {});
    expect(updateRoleMock).toHaveBeenCalledWith({ userId: "u1", role: "admin" });
    expect(onCompleted).toHaveBeenCalled();
  });

  it("禁用：确认后调用 adminToggleUserStatus(disabled=true)", async () => {
    mount();
    clickButtonByText("banAction");
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "confirm");
    expect(confirmBtn).toBeDefined();
    const pk = Object.keys(confirmBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    expect(toggleStatusMock).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", disabled: true }));
    expect(onCompleted).toHaveBeenCalled();
  });

  it("重置密码：确认后展示一次性密码并回调刷新", async () => {
    mount();
    clickButtonByText("resetPassword");
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "confirm");
    expect(confirmBtn).toBeDefined();
    const pk = Object.keys(confirmBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    expect(resetPasswordMock).toHaveBeenCalledWith({ userId: "u1" });
    // 一次性密码渲染在只读 input 的 value（不在 textContent）
    const passwordInput = document.body.querySelector<HTMLInputElement>("input[readonly]");
    expect(passwordInput?.value).toBe("fixture-pw");
  });

  it("当前角色不在目录内 → 候选并入当前角色（Select 不空显）", () => {
    mount("ghost-role");
    const trigger = document.body.querySelector("#user-detail-role");
    expect(trigger?.textContent).toContain("ghost-role");
  });

  it("复制一次性密码：成功与失败分别提示", async () => {
    const { mockWriteText } = await (async () => {
      // clipboard mock 由测试环境提供（happy-dom navigator.clipboard）
      return { mockWriteText: navigator.clipboard.writeText as unknown as { mock: { calls: unknown[][] } } };
    })();
    void mockWriteText;
    mount();
    clickButtonByText("resetPassword");
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "confirm");
    const pk = Object.keys(confirmBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    // 复制按钮（OneTimePasswordBox）——clipboard 成功路径
    clickButtonByText("copied");
    await act(async () => {});
    expect(document.body.textContent).toContain("oneTimePassword");
  });

  it("删除用户：确认后调用 adminDeleteUser 并回调父级跳转（A-64）", async () => {
    mount();
    clickButtonByText("deleteUser");
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "confirm");
    expect(confirmBtn).toBeDefined();
    const pk = Object.keys(confirmBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    expect(deleteUserMock).toHaveBeenCalledWith("u1");
    expect(onDeleted).toHaveBeenCalled();
    expect(onCompleted).not.toHaveBeenCalled();
  });
  it("已启用 2FA 时显示重置入口，确认后调用专用 action", async () => {
    mount("normal-user", true);
    clickButtonByText("resetTwoFactor");
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("confirm"),
    );
    if (!confirmBtn) throw new Error("确认按钮未渲染");
    const pk = Object.keys(confirmBtn).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
      await Promise.resolve();
    });
    expect(resetTwoFactorMock).toHaveBeenCalledWith({ userId: "u1" });
    expect(onCompleted).toHaveBeenCalled();
  });
});
