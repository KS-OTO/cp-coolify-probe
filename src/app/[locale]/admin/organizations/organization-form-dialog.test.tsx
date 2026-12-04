/// <reference lib="dom" />

/**
 * 组织表单对话框单测（`organization-form-dialog.tsx`）：
 * 新建/编辑标题与字段差异、字段变更回调、保存 busy 态、取消回调。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-organizations") {
      return {
        drawerNewTitle: "新建组织",
        drawerEditTitle: "编辑组织",
        formName: "组织名称",
        formParent: "上级组织",
        parentPlaceholder: "无（顶层组织）",
        formDescription: "描述",
        formInitialAdmin: "初始管理员邮箱",
        initialAdminPlaceholder: "admin@acme.test",
        initialAdminHint: "留空则创建者为 owner",
        save: "保存",
      };
    }
    return { "admin-pages.cancel": "取消", "admin-pages.saving": "保存中..." };
  },
}));

const { OrganizationFormDialog } = await import("./organization-form-dialog");
const { ROOT_OPTION_VALUE } = await import("./organization-tree");

afterEach(() => {
  document.body.innerHTML = "";
});

const ITEM = {
  id: "o1",
  name: "总部",
  description: "总部组织",
  parentId: null,
  memberCount: 3,
  createdAt: "2026-11-23T00:00:00.000Z",
};

const VALUES = { name: "", description: "", parentId: "", initialAdminEmail: "" };

/** 挂载并把 props 更新能力交回测试（模拟页面受控状态）。 */
function mount(overrides: Partial<React.ComponentProps<typeof OrganizationFormDialog>> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const props: React.ComponentProps<typeof OrganizationFormDialog> = {
    open: true,
    item: null,
    values: VALUES,
    parentOptions: [{ value: "o2", label: "分部" }],
    saving: false,
    onChange: mock(() => {}),
    onOpenChange: mock(() => {}),
    onSave: mock(() => {}),
    ...overrides,
  };
  act(() => {
    root.render(React.createElement(OrganizationFormDialog, props));
  });
  return {
    props,
    container,
    dialog: () => document.body.querySelector<HTMLElement>('[data-slot="dialog-content"]'),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationFormDialog", () => {
  it("新建：标题为「新建组织」并展示初始管理员字段", () => {
    const h = mount();
    const dialog = h.dialog();
    expect(dialog?.textContent).toContain("新建组织");
    expect(dialog?.querySelector("#org-initial-admin")).not.toBeNull();
    h.unmount();
  });

  it("编辑：标题为「编辑组织」且隐藏初始管理员字段", () => {
    const h = mount({ item: ITEM, values: { ...VALUES, name: "总部", parentId: "o2" } });
    const dialog = h.dialog();
    expect(dialog?.textContent).toContain("编辑组织");
    expect(dialog?.querySelector("#org-initial-admin")).toBeNull();
    h.unmount();
  });

  it("输入名称触发 onChange({name})", () => {
    const h = mount();
    const input = h.dialog()?.querySelector<HTMLInputElement>("#org-name");
    expect(input).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "北区");
    act(() => {
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(h.props.onChange).toHaveBeenCalledWith({ name: "北区" });
    h.unmount();
  });

  it("保存中：保存按钮禁用且文案切换为「保存中...」", () => {
    const h = mount({ saving: true });
    const saveButton = Array.from(h.dialog()?.querySelectorAll("button") ?? []).find((b) =>
      (b.textContent ?? "").includes("保存中"),
    );
    expect(saveButton).toBeDefined();
    expect(saveButton?.disabled).toBe(true);
    h.unmount();
  });

  it("取消：回调 onOpenChange(false)", () => {
    const h = mount();
    const cancelButton = Array.from(h.dialog()?.querySelectorAll("button") ?? []).find((b) =>
      (b.textContent ?? "").includes("取消"),
    );
    act(() => {
      cancelButton?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(h.props.onOpenChange).toHaveBeenCalledWith(false);
    h.unmount();
  });

  it("顶层选项使用 ROOT_OPTION_VALUE 而非空串", () => {
    expect(ROOT_OPTION_VALUE).toBe("__root__");
  });
});
