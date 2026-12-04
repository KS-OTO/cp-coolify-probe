/// <reference lib="dom" />

/**
 * 管理端组织成员区测试（A-19）。
 *
 * 断言「UI 输入 → action 入参」与写后回读/提示：成员增删改一律经 oRPC
 * `organizations.member*` → better-auth 官方端点，本区不碰数据访问。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockAdd = mock(async (): Promise<unknown> => ({ ok: true }));
const mockRemove = mock(async (): Promise<unknown> => ({ ok: true }));
const mockRole = mock(async (): Promise<unknown> => ({ ok: true }));
const mockOnChanged = mock(async () => {});
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("@/actions/organizations", () => ({
  adminAddOrganizationMember: mockAdd,
  adminRemoveOrganizationMember: mockRemove,
  adminUpdateOrganizationMemberRole: mockRole,
}));

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

mock.module("next-intlayer", () => ({
  useIntlayer: () =>
    new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, prop) => (typeof prop === "string" ? prop : target[prop as keyof typeof target]),
    }),
}));

/**
 * Radix Select 在 happy-dom 下无法开合：替身额外挂一个按钮，
 * 点击即以 "admin" 触发 onValueChange（覆盖角色变更与脏值收敛）。
 */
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

const { OrganizationAdminMembersSection, toOrganizationRole } = await import("./organization-admin-members-section");

const members = [
  { memberId: "m-1", id: "u-1", name: "Owner", email: "o@b.test", role: "owner" },
  { memberId: "m-2", id: "u-2", name: "Worker", email: null, role: "member" },
];

afterEach(() => {
  document.body.innerHTML = "";
  for (const fn of [mockAdd, mockRemove, mockRole, mockOnChanged, mockToastSuccess, mockToastError]) {
    // mockReset() 连实现一起清掉：写 action 必须恢复「成功」默认值，
    // 否则组件读到 undefined.ok 抛错，用例互相污染
    fn.mockReset();
  }
  for (const fn of [mockAdd, mockRemove, mockRole]) fn.mockResolvedValue({ ok: true });
  mockOnChanged.mockResolvedValue(undefined);
});

/**
 * 渲染成员区。
 *
 * @param props - 覆盖默认成员列表
 * @returns 容器与卸载句柄
 */
function render(props: { members?: typeof members } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(OrganizationAdminMembersSection, {
        organizationId: "org-1",
        members: props.members ?? members,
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
 * 受控输入变更（React 监听原生 input 事件）。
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

describe("toOrganizationRole", () => {
  it("契约内角色原样返回，契约外回落默认", () => {
    expect(toOrganizationRole("owner")).toBe("owner");
    expect(toOrganizationRole("admin")).toBe("admin");
    expect(toOrganizationRole("member")).toBe("member");
    expect(toOrganizationRole("superuser")).toBe("member");
  });
});

describe("OrganizationAdminMembersSection", () => {
  it("渲染成员行（email 空值显示占位）与添加表单", () => {
    const { container, unmount } = render();
    expect(container.textContent).toContain("Owner");
    expect(container.textContent).toContain("Worker");
    expect(container.querySelector("#member-email")).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="admin-member-row"]')).toHaveLength(2);
    unmount();
  });

  it("空成员：渲染空态提示", () => {
    const { container, unmount } = render({ members: [] });
    expect(container.textContent).toContain("membersEmpty");
    unmount();
  });

  it("添加成员：邮箱 + 角色透传 action，成功后清空输入并回读", async () => {
    const { container, unmount } = render();
    typeInto(container, "member-email", " new@b.test ");
    await act(async () => {
      buttonByText(container, "actionAdd")?.click();
    });
    await flush();

    expect(mockAdd).toHaveBeenCalledWith({ id: "org-1", email: "new@b.test", role: "member" });
    expect(mockToastSuccess).toHaveBeenCalledWith("msgMemberAdded");
    expect(mockOnChanged).toHaveBeenCalledTimes(1);
    expect((container.querySelector("#member-email") as HTMLInputElement | null)?.value).toBe("");
    unmount();
  });

  it("邮箱为空只提示不发请求", async () => {
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionAdd")?.click();
    });

    expect(mockToastError).toHaveBeenCalledWith("emailRequired");
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockOnChanged).not.toHaveBeenCalled();
    unmount();
  });

  it("写失败：透传 procedure 错误且不回读", async () => {
    mockAdd.mockResolvedValueOnce({ ok: false, error: { message: "已是成员" } });
    const { container, unmount } = render();
    typeInto(container, "member-email", "dup@b.test");
    await act(async () => {
      buttonByText(container, "actionAdd")?.click();
    });
    await flush();

    expect(mockToastError).toHaveBeenCalledWith("已是成员");
    expect(mockOnChanged).not.toHaveBeenCalled();
    unmount();
  });

  it("写失败且无 message：用字典兜底文案", async () => {
    mockRemove.mockResolvedValueOnce({ ok: false });
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionRemove")?.click();
    });
    await act(async () => {
      confirmDialogButton("actionRemove")?.click();
    });
    await flush();

    expect(mockToastError).toHaveBeenCalledWith("msgActionFailed");
    unmount();
  });

  it("移除成员用 member 行 ID（AlertDialog 二次确认后执行）", async () => {
    const { container, unmount } = render();
    expect(document.body.textContent).not.toContain("confirmRemoveDesc");
    await act(async () => {
      buttonByText(container, "actionRemove")?.click();
    });
    expect(document.body.textContent).toContain("confirmRemoveDesc");
    await act(async () => {
      confirmDialogButton("actionRemove")?.click();
    });
    await flush();

    expect(mockRemove).toHaveBeenCalledWith({ id: "org-1", memberId: "m-1" });
    expect(mockToastSuccess).toHaveBeenCalledWith("msgMemberRemoved");
    unmount();
  });

  it("行内改角色：Select 值收敛为契约角色后调 memberRole", async () => {
    const { container, unmount } = render();
    const rowSelect = container.querySelectorAll('[data-testid="select-change"]')[0];
    await act(async () => {
      rowSelect?.dispatchEvent(new window.Event("click", { bubbles: true }));
    });
    await flush();

    expect(mockRole).toHaveBeenCalledWith({ id: "org-1", memberId: "m-1", role: "admin" });
    expect(mockToastSuccess).toHaveBeenCalledWith("msgRoleUpdated");
    unmount();
  });

  it("添加表单角色下拉可改为 admin 并提交", async () => {
    const { container, unmount } = render();
    typeInto(container, "member-email", "a@b.test");
    const addRoleSelect = container.querySelectorAll('[data-testid="select-change"]')[2];
    await act(async () => {
      addRoleSelect?.dispatchEvent(new window.Event("click", { bubbles: true }));
    });
    await act(async () => {
      buttonByText(container, "actionAdd")?.click();
    });
    await flush();

    expect(mockAdd).toHaveBeenLastCalledWith({ id: "org-1", email: "a@b.test", role: "admin" });
    unmount();
  });

  it("写进行中禁用表格控件（busy 单一来源）", async () => {
    let release: (() => void) | undefined;
    mockAdd.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true });
        }),
    );
    const { container, unmount } = render();
    typeInto(container, "member-email", "slow@b.test");
    act(() => {
      buttonByText(container, "actionAdd")?.click();
    });

    expect(buttonByText(container, "actionRemove")?.disabled).toBe(true);
    release?.();
    await flush();
    expect(buttonByText(container, "actionRemove")?.disabled).toBe(false);
    unmount();
  });

  it("移除确认弹窗点取消：关闭弹窗且不调 action", async () => {
    const { container, unmount } = render();
    await act(async () => {
      buttonByText(container, "actionRemove")?.click();
    });
    expect(document.body.textContent).toContain("confirmRemoveDesc");

    await act(async () => {
      confirmDialogButton("admin-pages.cancel")?.click();
    });
    await flush();

    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    expect(mockRemove).not.toHaveBeenCalled();
    unmount();
  });
});
