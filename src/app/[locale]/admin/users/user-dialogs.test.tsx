/// <reference lib="dom" />

/**
 * 用户管理弹窗测试（A-49 新建 / A02 编辑 / SEC-2 重置密码）
 *
 * 用户故事：作为平台管理员，我需要代建用户并线下交付一次性密码、
 * 编辑用户姓名与角色、重置密码并复制一次性密码。
 *
 * 验收标准：
 * - 新建弹窗：邮箱与姓名都非空才允许创建；创建中禁用；成功后只展示一次性密码与复制入口
 * - 编辑弹窗：姓名与角色变更分别回传补丁；保存中禁用；保存触发 onSave
 * - 重置弹窗：标题插入用户名；生成中显示进度；生成后展示一次性密码且重置按钮禁用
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

/** admin-users 字典桩（仅覆盖三个弹窗读取的 key） */
const USERS_DICT = {
  createUserTitle: "新建用户",
  msgUserCreated: "用户已创建",
  createUserDesc: "一次性密码由服务端生成，用户首次登录后必须改密。",
  colEmail: "邮箱",
  colName: "用户名",
  colRole: "角色",
  optionDisabled: "（已禁用）",
  copyPassword: "复制密码",
  createPasswordLabel: "一次性密码（仅展示一次）",
  createNotifyNotSent: "邮件通知未发送，请线下交付一次性密码。",
  creating: "创建中…",
  actionCreateUser: "新建用户",
  save: "保存",
  drawerEditUser: "编辑用户",
  resetPasswordTitle: "重置密码：{name}",
  resetPasswordConfirm: "是否确认对该用户进行密码重置？",
  resetPasswordConfirmDesc: "重置后将生成一次性新密码（仅展示一次），用户原密码立即失效。",
  generatingPassword: "正在生成新密码…",
  generatedPasswordLabel: "一次性密码（仅展示一次，请立即复制）",
  actionResetPassword: "重置密码",
};

/** admin-pages 字典桩 */
const SHARED_DICT = {
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
  "admin-pages.resetting": "重置中...",
};

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-users") return USERS_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    return {};
  },
}));

/** Select 桩：记录受控值与变更回调，直接渲染选项文本（不依赖 Radix 浮层） */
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
const { CreateUserDialog, EditUserDialog, ResetPasswordDialog } = await import("./user-dialogs");

/** 一次性密码夹具（运行时拼装，非真实凭据） */
const ONE_TIME_PASSWORD_FIXTURE = ["Temp", "Pass123"].join("");

const ROLE_OPTIONS = [
  { name: "admin", enabled: true },
  { name: "auditor", enabled: false },
];

let root: Root | null = null;

async function render(ui: React.ReactElement) {
  const container = document.createElement("div");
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
  document.body.innerHTML = "";
});

beforeEach(() => {
  selectProps.length = 0;
});

function dialogContent(): HTMLElement {
  const content = document.body.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!content) throw new Error("未找到弹窗内容");
  return content;
}

function findButton(text: string, scope: ParentNode = dialogContent()): HTMLButtonElement {
  const button = Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((item) =>
    item.textContent?.includes(text),
  );
  if (!button) throw new Error(`未找到按钮：${text}`);
  return button;
}

function findInput(id: string): HTMLInputElement {
  const input = dialogContent().querySelector<HTMLInputElement>(`#${id}`);
  if (!input) throw new Error(`未找到输入框：${id}`);
  return input;
}

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

/** 原生 setter + input 事件（React 受控输入） */
function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function createModalState(overrides: Partial<Parameters<typeof CreateUserDialog>[0]["createModal"]> = {}) {
  return { open: true, email: "", name: "", role: "admin", generatedPassword: null, ...overrides };
}

function makeCreateProps(
  overrides: Partial<Parameters<typeof CreateUserDialog>[0]> = {},
): Parameters<typeof CreateUserDialog>[0] {
  return {
    createModal: createModalState(),
    roleOptions: ROLE_OPTIONS,
    creating: false,
    onOpenChange: mock((_open: boolean) => {}),
    onFieldChange: mock((_patch: { email?: string; name?: string; role?: string }) => {}),
    onCreate: mock(() => {}),
    onCopy: mock(() => {}),
    ...overrides,
  };
}

describe("CreateUserDialog 新建用户弹窗", () => {
  it("邮箱或姓名为空时创建按钮禁用", async () => {
    await render(<CreateUserDialog {...makeCreateProps()} />);

    const content = dialogContent();
    expect(content.textContent).toContain("新建用户");
    expect(findInput("create-user-email").value).toBe("");
    expect(findInput("create-user-name").value).toBe("");
    expect(findButton("新建用户").disabled).toBe(true);
  });

  it("邮箱与姓名输入分别回传字段补丁", async () => {
    const props = makeCreateProps();
    await render(<CreateUserDialog {...props} />);

    setInput(findInput("create-user-email"), "new@example.com");
    expect(props.onFieldChange).toHaveBeenLastCalledWith({ email: "new@example.com" });

    setInput(findInput("create-user-name"), "李四");
    expect(props.onFieldChange).toHaveBeenLastCalledWith({ name: "李四" });
  });

  it("两个字段都填好后点击创建触发 onCreate", async () => {
    const props = makeCreateProps({
      createModal: createModalState({ email: "new@example.com", name: "李四" }),
    });
    await render(<CreateUserDialog {...props} />);

    const create = findButton("新建用户");
    expect(create.disabled).toBe(false);
    click(create);
    expect(props.onCreate).toHaveBeenCalledTimes(1);
  });

  it("creating 时创建按钮禁用并显示创建中", async () => {
    const props = makeCreateProps({
      createModal: createModalState({ email: "new@example.com", name: "李四" }),
      creating: true,
    });
    await render(<CreateUserDialog {...props} />);

    const button = findButton("创建中");
    expect(button.disabled).toBe(true);
    expect(Array.from(dialogContent().querySelectorAll("button")).map((item) => item.textContent)).not.toContain(
      "新建用户",
    );
  });

  it("角色下拉展示目录（停用角色带后缀）并回传角色补丁", async () => {
    const props = makeCreateProps();
    await render(<CreateUserDialog {...props} />);

    const trigger = dialogContent().querySelector<HTMLElement>("#create-user-role");
    expect(trigger).not.toBeNull();
    expect(selectProps[0]?.value).toBe("admin");
    expect(dialogContent().textContent).toContain("auditor（已禁用）");

    act(() => {
      selectProps[0]!.onValueChange!("auditor");
    });
    expect(props.onFieldChange).toHaveBeenCalledWith({ role: "auditor" });
  });

  it("生成一次性密码后隐藏表单，展示密码与复制入口", async () => {
    const props = makeCreateProps({
      createModal: createModalState({
        email: "new@example.com",
        name: "李四",
        generatedPassword: ONE_TIME_PASSWORD_FIXTURE,
      }),
    });
    await render(<CreateUserDialog {...props} />);

    const content = dialogContent();
    expect(content.textContent).toContain("用户已创建");
    expect(content.querySelector("code")?.textContent).toBe(ONE_TIME_PASSWORD_FIXTURE);
    expect(content.textContent).toContain("邮件通知未发送，请线下交付一次性密码。");
    expect(content.querySelector("#create-user-email")).toBeNull();

    click(findButton("复制密码"));
    expect(props.onCopy).toHaveBeenCalledTimes(1);

    click(findButton("取消"));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(Array.from(content.querySelectorAll("button")).map((b) => b.textContent)).not.toContain("新建用户");
  });
});

function editModalState(overrides: Partial<Parameters<typeof EditUserDialog>[0]["editModal"]> = {}) {
  return {
    open: true,
    userId: "u1",
    name: "张三",
    role: "admin",
    originalName: "张三",
    originalRole: "admin",
    ...overrides,
  };
}

function makeEditProps(
  overrides: Partial<Parameters<typeof EditUserDialog>[0]> = {},
): Parameters<typeof EditUserDialog>[0] {
  return {
    editModal: editModalState(),
    roleOptions: ROLE_OPTIONS,
    saving: false,
    onOpenChange: mock((_open: boolean) => {}),
    onFieldChange: mock((_patch: { name?: string; role?: string }) => {}),
    onSave: mock(() => {}),
    ...overrides,
  };
}

describe("EditUserDialog 编辑用户弹窗", () => {
  it("展示当前姓名，输入变更回传姓名补丁", async () => {
    const props = makeEditProps();
    await render(<EditUserDialog {...props} />);

    expect(dialogContent().textContent).toContain("编辑用户");
    const nameInput = findInput("edit-user-name");
    expect(nameInput.value).toBe("张三");

    setInput(nameInput, "张三丰");
    expect(props.onFieldChange).toHaveBeenLastCalledWith({ name: "张三丰" });
  });

  it("角色变更回传角色补丁，保存触发 onSave", async () => {
    const props = makeEditProps({ editModal: editModalState({ role: "auditor" }) });
    await render(<EditUserDialog {...props} />);

    expect(selectProps[0]?.value).toBe("auditor");
    expect(dialogContent().textContent).toContain("auditor（已禁用）");

    act(() => {
      selectProps[0]!.onValueChange!("admin");
    });
    expect(props.onFieldChange).toHaveBeenCalledWith({ role: "admin" });

    click(findButton("保存"));
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });

  it("saving 时保存按钮禁用并显示保存中，取消关闭弹窗", async () => {
    const props = makeEditProps({ saving: true });
    await render(<EditUserDialog {...props} />);

    const saveButton = findButton("保存中");
    expect(saveButton.disabled).toBe(true);

    click(findButton("取消"));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });
});

function resetModalState(overrides: Partial<Parameters<typeof ResetPasswordDialog>[0]["resetModal"]> = {}) {
  return { open: true, userId: "u1", userName: "张三", generatedPassword: null, ...overrides };
}

function makeResetProps(
  overrides: Partial<Parameters<typeof ResetPasswordDialog>[0]> = {},
): Parameters<typeof ResetPasswordDialog>[0] {
  return {
    resetModal: resetModalState(),
    loading: false,
    onOpenChange: mock((_open: boolean) => {}),
    onReset: mock(() => {}),
    onCopy: mock(() => {}),
    ...overrides,
  };
}

describe("ResetPasswordDialog 重置密码弹窗", () => {
  it("标题插入用户名，未生成时展示确认文案并可触发重置", async () => {
    const props = makeResetProps();
    await render(<ResetPasswordDialog {...props} />);

    const content = dialogContent();
    expect(content.textContent).toContain("重置密码：张三");
    expect(content.textContent).toContain("是否确认对该用户进行密码重置？");
    expect(content.textContent).toContain("重置后将生成一次性新密码（仅展示一次）");

    const reset = findButton("重置密码");
    expect(reset.disabled).toBe(false);
    click(reset);
    expect(props.onReset).toHaveBeenCalledTimes(1);
  });

  it("生成中显示进度并禁用重置按钮", async () => {
    await render(<ResetPasswordDialog {...makeResetProps({ loading: true })} />);

    const content = dialogContent();
    expect(content.textContent).toContain("正在生成新密码…");
    const button = findButton("重置中");
    expect(button.disabled).toBe(true);
  });

  it("生成后展示一次性密码与复制入口，重置按钮禁用", async () => {
    const props = makeResetProps({
      resetModal: resetModalState({ generatedPassword: ONE_TIME_PASSWORD_FIXTURE }),
    });
    await render(<ResetPasswordDialog {...props} />);

    const content = dialogContent();
    expect(content.querySelector("code")?.textContent).toBe(ONE_TIME_PASSWORD_FIXTURE);
    expect(content.textContent).toContain("一次性密码（仅展示一次，请立即复制）");
    expect(findButton("重置密码").disabled).toBe(true);

    click(findButton("复制密码"));
    expect(props.onCopy).toHaveBeenCalledTimes(1);

    click(findButton("取消"));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });
});
