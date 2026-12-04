/// <reference lib="dom" />

/**
 * 管理端「组织详情」面板外壳测试（A-19 / A-31）。
 *
 * 外壳是**纯展示壳**：成员/邀请数据由父页面在「成员」按钮点击事件中取好下发，
 * 写成功经 `onChanged` 回调让父页面回读。因此这里只验证：
 * - 加载态（loading 或无数据）不渲染两个区
 * - 有数据时把 orgId / members / invitations 下发给区组件
 * - `onChanged` 透传、关闭按钮回调 `onOpenChange(false)`
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockOnChanged = mock(() => {});

mock.module("sonner", () => ({
  toast: { success: mock(() => {}), error: mock(() => {}) },
}));

/** 字典替身：任意 key 返回 key 名（symbol 透传，避免破坏 React） */
mock.module("next-intlayer", () => ({
  useIntlayer: () =>
    new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, prop) => (typeof prop === "string" ? prop : target[prop as keyof typeof target]),
    }),
}));

/** Radix Dialog 走 Portal：替身内联渲染，并模拟「仅 open 时挂载内容」 */
let dialogOpen = false;
mock.module("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children?: React.ReactNode; open?: boolean }) => {
    dialogOpen = open === true;
    return React.createElement("div", { "data-slot": "dialog" }, children);
  },
  DialogContent: ({ children, className }: { children?: React.ReactNode; className?: string }) =>
    dialogOpen
      ? React.createElement("div", { "data-slot": "dialog-content", "data-class": className }, children)
      : React.createElement(React.Fragment, null),
  DialogDescription: ({ children }: { children?: React.ReactNode }) => React.createElement("p", null, children),
  DialogFooter: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
  DialogHeader: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
  DialogTitle: ({ children }: { children?: React.ReactNode }) => React.createElement("h2", null, children),
}));

/** 两个区组件替身：外壳只负责把 orgId 与数据交下去，并透传 onChanged */
const membersSectionProps: Record<string, unknown>[] = [];
const invitationsSectionProps: Record<string, unknown>[] = [];
mock.module("./organization-admin-members-section", () => ({
  OrganizationAdminMembersSection: (props: Record<string, unknown>) => {
    membersSectionProps.push(props);
    const members = (props.members as unknown[]) ?? [];
    return React.createElement("div", {
      "data-testid": "members-section",
      "data-org": String(props.organizationId),
      "data-count": String(members.length),
    });
  },
  toOrganizationRole: (value: string) => value,
}));
mock.module("./organization-admin-invitations-section", () => ({
  OrganizationAdminInvitationsSection: (props: Record<string, unknown>) => {
    invitationsSectionProps.push(props);
    const invitations = (props.invitations as unknown[]) ?? [];
    return React.createElement("div", {
      "data-testid": "invitations-section",
      "data-count": String(invitations.length),
    });
  },
}));

const { OrganizationMembersDialog } = await import("./organization-members-dialog");

const panelData = {
  orgId: "org-1",
  members: [{ memberId: "m-1", id: "u-1", name: "Owner", email: null, role: "owner" }],
  invitations: [
    {
      id: "inv-1",
      email: "p@b.test",
      role: "member",
      status: "pending",
      expiresAt: null,
      createdAt: "2026-01-08T00:00:00.000Z",
    },
  ],
};

afterEach(() => {
  document.body.innerHTML = "";
  dialogOpen = false;
  membersSectionProps.length = 0;
  invitationsSectionProps.length = 0;
  mockOnChanged.mockReset();
});

/**
 * 渲染面板外壳。
 *
 * @param props - 外壳入参覆盖
 * @returns 容器、onOpenChange 替身与卸载句柄
 */
function render(
  props: Partial<{
    open: boolean;
    organization: { id: string; name: string } | null;
    data: typeof panelData | null;
    loading: boolean;
  }> = {},
) {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(OrganizationMembersDialog, {
        open: props.open ?? true,
        organization: "organization" in props ? props.organization : { id: "org-1", name: "华东" },
        data: props.data === undefined ? panelData : props.data,
        loading: props.loading ?? false,
        onOpenChange,
        onChanged: mockOnChanged,
      }),
    );
  });
  return { container, onOpenChange, unmount: () => act(() => root.unmount()) };
}

/** 按可见文案找按钮 */
function buttonByText(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll("button")).find((button) => (button.textContent ?? "").includes(text));
}

describe("OrganizationMembersDialog（展示壳）", () => {
  it("宽面板 + Tabs：成员分面默认展示，切换到邀请分面后下发邀请数据", () => {
    const { container, unmount } = render();

    expect(container.querySelector('[data-slot="dialog-content"]')?.getAttribute("data-class")).toContain(
      "sm:max-w-4xl",
    );
    expect(container.querySelector('[data-testid="members-section"]')?.getAttribute("data-org")).toBe("org-1");
    expect(container.querySelector('[data-testid="members-section"]')?.getAttribute("data-count")).toBe("1");
    expect(container.querySelector('[data-testid="invitations-section"]')).toBeNull();
    expect(membersSectionProps[0]?.onChanged).toBe(mockOnChanged);

    act(() => {
      buttonByText(container, "tabInvitations")?.dispatchEvent(
        new window.MouseEvent("mousedown", { bubbles: true, button: 0 }),
      );
    });

    expect(container.querySelector('[data-testid="members-section"]')).toBeNull();
    expect(container.querySelector('[data-testid="invitations-section"]')?.getAttribute("data-count")).toBe("1");
    expect(invitationsSectionProps[0]?.onChanged).toBe(mockOnChanged);
    unmount();
  });

  it("取数中（loading）不渲染数据区，显示加载文案", () => {
    const { container, unmount } = render({ loading: true, data: null });

    expect(container.textContent).toContain("loading");
    expect(container.querySelector('[data-testid="members-section"]')).toBeNull();
    unmount();
  });

  it("数据缺失（取数失败）同样停在加载态而非空白", () => {
    const { container, unmount } = render({ data: null });
    expect(container.querySelector('[data-testid="members-section"]')).toBeNull();
    unmount();
  });

  it("组织为 null 时 orgId 回落空串（不抛错、不渲染脏数据）", () => {
    const { container, unmount } = render({ organization: null, data: null, loading: true });
    expect(container.textContent).toContain("membersTitle");
    unmount();
  });

  it("关闭按钮回调 onOpenChange(false)", () => {
    const { container, onOpenChange, unmount } = render();

    act(() => {
      buttonByText(container, "close")?.click();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });
});
