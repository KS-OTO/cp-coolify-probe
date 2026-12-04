/// <reference lib="dom" />

/**
 * 管理端组织邀请区测试（A-31）。
 *
 * 发送 / 重发 / 撤销一律经 oRPC `organizations.invite` / `invitationCancel`
 * → better-auth 官方 `createInvitation`（`resend`）/ `cancelInvitation`。
 * 重点：仅 pending 邀请可重发/撤销；重发行的角色沿用邀请原角色（不落到默认 member）。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockInvite = mock(async (): Promise<unknown> => ({ ok: true }));
const mockCancel = mock(async (): Promise<unknown> => ({ ok: true }));
const mockOnChanged = mock(async () => {});
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

// 邀请区经 `./organization-admin-members-section` 复用角色归一，该模块会连带引入
// 成员写 action；mock.module 整体替换模块，故需一并补齐导出
mock.module("@/actions/organizations", () => ({
  adminInviteOrganizationMember: mockInvite,
  adminCancelOrganizationInvitation: mockCancel,
  adminAddOrganizationMember: mock(async () => ({ ok: true })),
  adminRemoveOrganizationMember: mock(async () => ({ ok: true })),
  adminUpdateOrganizationMemberRole: mock(async () => ({ ok: true })),
}));

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

mock.module("next-intlayer", () => ({
  useIntlayer: () =>
    new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, prop) => (typeof prop === "string" ? prop : target[prop as keyof typeof target]),
    }),
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (date: Date) => date.toISOString().slice(0, 10),
  }),
}));

/** Select 替身：额外按钮以 "admin" 触发 onValueChange */
mock.module("@/components/ui/select", () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children?: React.ReactNode;
    onValueChange?: (value: string) => void;
    value?: string;
  }) =>
    React.createElement(
      "div",
      { "data-testid": "select", "data-value": value },
      children,
      React.createElement(
        "button",
        {
          type: "button",
          "data-testid": "select-change",
          onClick: () => onValueChange?.("admin"),
        },
        "change",
      ),
    ),
  SelectContent: ({ children }: { children?: React.ReactNode }) => children,
  SelectItem: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("span", { "data-testid": "select-trigger" }, children),
  SelectValue: () => React.createElement("span", null, "value"),
}));

const { OrganizationAdminInvitationsSection } = await import("./organization-admin-invitations-section");

const invitations = [
  {
    id: "inv-1",
    email: "pending@b.test",
    role: "admin",
    status: "pending",
    expiresAt: "2026-01-09T00:00:00.000Z",
    createdAt: "2026-01-08T00:00:00.000Z",
  },
  {
    id: "inv-2",
    email: "canceled@b.test",
    role: "member",
    status: "canceled",
    expiresAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

afterEach(() => {
  document.body.innerHTML = "";
  for (const fn of [mockInvite, mockCancel, mockOnChanged, mockToastSuccess, mockToastError]) {
    fn.mockReset();
  }
  mockInvite.mockResolvedValue({ ok: true });
  mockCancel.mockResolvedValue({ ok: true });
  mockOnChanged.mockResolvedValue(undefined);
});

/**
 * 渲染邀请区。
 *
 * @param props - 覆盖默认邀请列表
 * @returns 容器与卸载句柄
 */
function render(props: { invitations?: typeof invitations } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(OrganizationAdminInvitationsSection, {
        organizationId: "org-1",
        invitations: props.invitations ?? invitations,
        onChanged: mockOnChanged,
      }),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 推进一个宏任务 */
async function flush() {
  const { promise, resolve } = Promise.withResolvers<void>();
  await act(async () => {
    setTimeout(resolve, 0);
    await promise;
  });
}

/**
 * 受控输入变更。
 *
 * @param container - 根容器
 * @param id - input id
 * @param value - 目标值
 */
function typeInto(container: HTMLElement, id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  act(() => {
    if (input) {
      setter?.call(input, value);
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    }
  });
}

/** 按可见文案找按钮 */
function buttonByText(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll("button")).find((button) => (button.textContent ?? "").includes(text));
}

/** 在 AlertDialog portal（role="alertdialog"）内按文案找确认按钮 */
function confirmDialogButton(text: string) {
  const dialog = document.body.querySelector('[role="alertdialog"]');
  return Array.from(dialog?.querySelectorAll("button") ?? []).find((button) =>
    (button.textContent ?? "").includes(text),
  );
}

describe("OrganizationAdminInvitationsSection", () => {
  it("渲染邀请行与状态徽标", () => {
    const { container, unmount } = render();
    expect(container.textContent).toContain("pending@b.test");
    expect(container.textContent).toContain("canceled@b.test");
    expect(container.querySelectorAll('[data-testid="admin-invitation-row"]')).toHaveLength(2);
    unmount();
  });

  it("渲染过期时间：有值按日期格式化，null 显示长期有效", () => {
    const { container, unmount } = render();
    const rows = Array.from(container.querySelectorAll('[data-testid="admin-invitation-row"]'));
    expect(rows[0]?.textContent).toContain("2026-01-09");
    expect(rows[1]?.textContent).toContain("expiresNever");
    unmount();
  });

  it("空邀请：渲染空态", () => {
    const { container, unmount } = render({ invitations: [] });
    expect(container.textContent).toContain("invitationsEmpty");
    unmount();
  });

  it("发送邀请：resend=false", async () => {
    const { container, unmount } = render();
    typeInto(container, "invite-email", "guest@b.test");
    await act(async () => {
      buttonByText(container, "actionInvite")?.click();
    });
    await flush();

    expect(mockInvite).toHaveBeenCalledWith({
      id: "org-1",
      email: "guest@b.test",
      role: "member",
      resend: false,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("msgInvited");
    expect(mockOnChanged).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("「发送并重发」按钮走 resend=true", async () => {
    const { container, unmount } = render();
    typeInto(container, "invite-email", "guest@b.test");
    await act(async () => {
      buttonByText(container, "actionInviteResend")?.click();
    });
    await flush();

    expect(mockInvite).toHaveBeenCalledWith({
      id: "org-1",
      email: "guest@b.test",
      role: "member",
      resend: true,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("msgInviteResent");
    unmount();
  });

  it("邮箱为空只提示不发请求", async () => {
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionInvite")?.click();
    });

    expect(mockToastError).toHaveBeenCalledWith("emailRequired");
    expect(mockInvite).not.toHaveBeenCalled();
    unmount();
  });

  it("行内重发：沿用邀请原角色（admin 不被降级成 member）", async () => {
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionResend")?.click();
    });
    await flush();

    expect(mockInvite).toHaveBeenCalledWith({
      id: "org-1",
      email: "pending@b.test",
      role: "admin",
      resend: true,
    });
    unmount();
  });

  it("行内撤销走官方 cancelInvitation（AlertDialog 二次确认后执行）", async () => {
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionCancel")?.click();
    });
    expect(document.body.textContent).toContain("confirmCancelInviteDesc");
    await act(async () => {
      confirmDialogButton("actionCancel")?.click();
    });
    await flush();

    expect(mockCancel).toHaveBeenCalledWith({ id: "org-1", invitationId: "inv-1" });
    expect(mockToastSuccess).toHaveBeenCalledWith("msgInvitationCancelled");
    unmount();
  });

  it("非 pending 邀请的重发/撤销禁用", () => {
    const { container, unmount } = render({ invitations: [invitations[1]] });
    expect(buttonByText(container, "actionResend")?.disabled).toBe(true);
    expect(buttonByText(container, "actionCancel")?.disabled).toBe(true);
    unmount();
  });

  it("写失败：透传 procedure 错误且不回读", async () => {
    mockCancel.mockResolvedValueOnce({ ok: false, error: { message: "邀请不存在" } });
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionCancel")?.click();
    });
    await act(async () => {
      confirmDialogButton("actionCancel")?.click();
    });
    await flush();

    expect(mockToastError).toHaveBeenCalledWith("邀请不存在");
    expect(mockOnChanged).not.toHaveBeenCalled();
    unmount();
  });

  it("邀请角色可切为 admin 后发送", async () => {
    const { container, unmount } = render({ invitations: [] });
    typeInto(container, "invite-email", "a@b.test");
    await act(async () => {
      container
        .querySelector('[data-testid="select-change"]')
        ?.dispatchEvent(new window.Event("click", { bubbles: true }));
    });
    await act(async () => {
      buttonByText(container, "actionInvite")?.click();
    });
    await flush();

    expect(mockInvite).toHaveBeenLastCalledWith({
      id: "org-1",
      email: "a@b.test",
      role: "admin",
      resend: false,
    });
    unmount();
  });

  it("撤销确认弹窗点取消：关闭弹窗且不调 action", async () => {
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionCancel")?.click();
    });
    expect(document.body.textContent).toContain("confirmCancelInviteDesc");

    await act(async () => {
      confirmDialogButton("admin-pages.cancel")?.click();
    });
    await flush();

    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    expect(mockCancel).not.toHaveBeenCalled();
    unmount();
  });
});
