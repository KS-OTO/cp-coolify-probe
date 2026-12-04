/// <reference lib="dom" />

/**
 * 批量操作条与批量编辑弹窗测试（A02 多选批量）
 *
 * 用户故事：作为平台管理员，我选中多个用户后需要看到已选数量，
 * 并能对整批用户改状态 / 改角色 / 删除，且单批数量受后端上限约束。
 *
 * 验收标准：
 * - 操作条展示「已选 N 项」，四个入口各自触发对应回调
 * - 批量上限常量与后端 schema 的 ids max(50) 对齐
 * - 状态/角色弹窗只在 kind 非空时渲染，标题与字段按 kind 切换
 * - 状态选择把非法值归一到 enable 后回调；确认按钮 busy 时禁用并显示保存中
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* Happy DOM 已在其他测试文件中注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

/** admin-users 字典桩（仅覆盖批量条与批量弹窗读取的 key） */
const USERS_DICT = {
  selectedCount: "已选 {count} 项",
  batchStatus: "批量改状态",
  batchRole: "批量改角色",
  batchDelete: "批量删除",
  batchClear: "清空选择",
  batchStatusLabel: "目标状态",
  batchRoleLabel: "目标角色",
  batchStatusEnable: "启用",
  batchStatusDisable: "禁用",
  batchConfirm: "执行",
  optionDisabled: "（已禁用）",
};

/** admin-pages 字典桩（弹窗页脚读取） */
const SHARED_DICT = {
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
};

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-users") return USERS_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    return {};
  },
}));

/** 记录每次 Select 渲染的受控值 / 变更回调（Radix Select 依赖浮层，测试用桩替身） */
interface SelectRenderProps {
  value?: string;
  onValueChange?: (value: string) => void;
  children?: React.ReactNode;
}
const selectProps: SelectRenderProps[] = [];

function SelectStub(props: SelectRenderProps) {
  selectProps.push(props);
  return <div data-slot="select">{props.children}</div>;
}

function SelectTriggerStub(props: React.ComponentProps<"div">) {
  return <div {...props} data-slot="select-trigger" />;
}

function SelectValueStub() {
  return <span data-slot="select-value" />;
}

function SelectContentStub(props: { children?: React.ReactNode }) {
  return <div data-slot="select-content">{props.children}</div>;
}

function SelectItemStub(props: { value?: string; children?: React.ReactNode }) {
  return (
    <div data-slot="select-item" data-value={props.value}>
      {props.children}
    </div>
  );
}

mock.module("@/components/ui/select", () => ({
  Select: SelectStub,
  SelectTrigger: SelectTriggerStub,
  SelectValue: SelectValueStub,
  SelectContent: SelectContentStub,
  SelectItem: SelectItemStub,
}));

// mock.module 必须先于被测模块加载，故用动态 import
const { BatchBar, BatchEditDialog, BATCH_LIMIT } = await import("./batch-bar");

/** 批量条回调夹具 */
function makeBarHandlers() {
  return {
    onStatus: mock(() => {}),
    onRole: mock(() => {}),
    onDelete: mock(() => {}),
    onClear: mock(() => {}),
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** 挂载组件并冲刷首帧 */
async function render(ui: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(ui);
  });
}

afterEach(async () => {
  if (root) {
    const current = root;
    await act(async () => {
      current.unmount();
    });
  }
  root = null;
  container = null;
  document.body.innerHTML = "";
});

beforeEach(() => {
  selectProps.length = 0;
});

function findButton(text: string, scope: ParentNode = document.body): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((item) =>
    item.textContent?.includes(text),
  );
  if (!button) throw new Error(`未找到按钮：${text}`);
  return button;
}

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function dialogContent(): HTMLElement {
  const content = document.body.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!content) throw new Error("未找到弹窗内容");
  return content;
}

const ROLE_OPTIONS = [
  { name: "admin", enabled: true },
  { name: "auditor", enabled: false },
];

describe("BatchBar 批量操作条", () => {
  it("展示已选数量并暴露四个批量动作入口", async () => {
    await render(<BatchBar count={3} {...makeBarHandlers()} />);
    const region = document.body.querySelector<HTMLElement>("section");
    expect(region).not.toBeNull();
    expect(region!.getAttribute("aria-label")).toBe("已选 3 项");
    expect(region!.textContent).toContain("已选 3 项");
    for (const label of ["批量改状态", "批量改角色", "批量删除", "清空选择"]) {
      expect(findButton(label, region!).textContent).toContain(label);
    }
  });

  it("四个按钮只触发各自对应的回调", async () => {
    const handlers = makeBarHandlers();
    await render(<BatchBar count={2} {...handlers} />);

    click(findButton("批量改状态"));
    expect(handlers.onStatus).toHaveBeenCalledTimes(1);
    expect(handlers.onRole).toHaveBeenCalledTimes(0);

    click(findButton("批量改角色"));
    expect(handlers.onRole).toHaveBeenCalledTimes(1);

    click(findButton("批量删除"));
    expect(handlers.onDelete).toHaveBeenCalledTimes(1);

    click(findButton("清空选择"));
    expect(handlers.onClear).toHaveBeenCalledTimes(1);
  });

  it("BATCH_LIMIT 与后端批量接口 ids max(50) 对齐", () => {
    expect(BATCH_LIMIT).toBe(50);
  });
});

describe("BatchEditDialog 批量编辑弹窗", () => {
  const baseProps = {
    count: 2,
    status: "enable" as const,
    role: "admin",
    roleOptions: ROLE_OPTIONS,
    busy: false,
    onStatusChange: mock(() => {}),
    onRoleChange: mock(() => {}),
    onCancel: mock(() => {}),
    onConfirm: mock(() => {}),
  };

  it("kind 为 null 时不渲染弹窗内容", async () => {
    await render(<BatchEditDialog {...baseProps} kind={null} />);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
  });

  it("状态模式展示已选数量与目标状态，取消/执行分别回调", async () => {
    const props = { ...baseProps, onCancel: mock(() => {}), onConfirm: mock(() => {}) };
    await render(<BatchEditDialog {...props} kind="status" />);

    const content = dialogContent();
    expect(content.textContent).toContain("批量改状态");
    expect(content.textContent).toContain("目标状态");
    expect(content.textContent).toContain("已选 2 项");
    expect(selectProps[0]?.value).toBe("enable");

    click(findButton("取消", content));
    expect(props.onCancel).toHaveBeenCalledTimes(1);

    click(findButton("执行", content));
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
  });

  it("状态选择把非法值归一到 enable 后回调", async () => {
    const onStatusChange = mock((_value: string) => {});
    await render(<BatchEditDialog {...baseProps} kind="status" onStatusChange={onStatusChange} />);

    const select = selectProps[0];
    expect(select).toBeDefined();
    act(() => {
      select!.onValueChange!("disable");
    });
    expect(onStatusChange).toHaveBeenLastCalledWith("disable");

    act(() => {
      select!.onValueChange!("something-else");
    });
    expect(onStatusChange).toHaveBeenLastCalledWith("enable");
    expect(onStatusChange).toHaveBeenCalledTimes(2);
  });

  it("busy 时确认按钮禁用并显示保存中", async () => {
    await render(<BatchEditDialog {...baseProps} kind="status" busy />);
    const content = dialogContent();

    const confirm = findButton("保存中", content);
    expect(confirm.disabled).toBe(true);
    expect(content.textContent).not.toContain("执行");
  });

  it("角色模式展示角色目录（停用角色带后缀），变更回调角色名", async () => {
    const onRoleChange = mock((_value: string) => {});
    // oxlint-disable-next-line jsx-a11y/aria-role -- `role` 是 BatchEditDialog 的业务 prop（目标角色名），非 ARIA 属性
    await render(<BatchEditDialog {...baseProps} kind="role" role="auditor" onRoleChange={onRoleChange} />);

    const content = dialogContent();
    expect(content.textContent).toContain("批量改角色");
    expect(content.textContent).toContain("目标角色");
    expect(content.textContent).toContain("auditor（已禁用）");
    expect(content.textContent).not.toContain("目标状态");
    expect(selectProps).toHaveLength(1);
    expect(selectProps[0]?.value).toBe("auditor");

    act(() => {
      selectProps[0]!.onValueChange!("admin");
    });
    expect(onRoleChange).toHaveBeenCalledWith("admin");
  });

  it("Esc 关闭弹窗：onOpenChange(false) 回调 onCancel", async () => {
    const onCancel = mock(() => {});
    await render(<BatchEditDialog {...baseProps} kind="status" onCancel={onCancel} />);
    expect(dialogContent()).toBeDefined();

    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
