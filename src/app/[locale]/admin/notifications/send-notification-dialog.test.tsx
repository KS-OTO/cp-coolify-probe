/// <reference lib="dom" />

/**
 * 用户故事：作为管理员，我不会误发空通知或受众不完整的通知；
 * 发送成功后弹窗关闭并刷新列表，失败时保留输入可重试，取消后再次打开是干净表单。
 *
 * 验收标准：
 * - 初始发送按钮禁用；标题/正文缺一不可，role/user 受众必须选完目标
 * - 标题/正文长度上限与空结果提示可见
 * - 成功提示替换实际接收人数并回调 onSent；失败回退字典文案且不关闭
 * - 取消/关闭后重置表单
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

// ---------------------------------------------------------------------------
// 模块桩：mock.module 必须先于被测模块加载
// ---------------------------------------------------------------------------

const NOTIFICATIONS_DICT = {
  title: "消息通知",
  sendNotification: "发送通知",
  sendDescription: "向全体用户、指定角色或指定用户发送站内通知",
  sendTitle: "标题",
  sendBody: "正文",
  sendAudience: "受众",
  audienceAll: "全体用户",
  audienceRole: "指定角色",
  audienceUser: "指定用户",
  sendRole: "角色",
  sendUser: "用户",
  sendUserPlaceholder: "搜索姓名或邮箱",
  sendUserEmpty: "未找到匹配用户",
  sendLevel: "级别",
  levelInfo: "普通",
  levelWarning: "提醒",
  levelCritical: "重要",
  sendCancel: "取消",
  sendSubmit: "发送",
  sendSubmitting: "发送中…",
  msgSendSuccess: "已发送给 {count} 位用户",
  msgSendFailed: "发送失败，请稍后重试",
};

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => (key === "admin-notifications" ? NOTIFICATIONS_DICT : {}),
}));

/** Server Action 返回值桩（仅用于本文件断言，不影响被测模块类型） */
type ActionResult = { ok: boolean; data?: unknown; error?: { message?: string } | null };

const mockSend = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { created: 3 },
}));
const mockListRoles = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: [{ id: "r1", name: "teacher" }],
}));
const mockListUsers = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: {
    items: [{ id: "u1", name: "张三", email: "zhangsan@example.com" }],
    total: 1,
    page: 1,
    pageSize: 10,
  },
}));
const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});

mock.module("@/actions/notifications", () => ({
  adminSendNotification: mockSend,
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));
mock.module("@/actions/users", () => ({ adminListUsers: mockListUsers }));
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

const { SendNotificationDialog } = await import("./send-notification-dialog");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------

const onSent = mock(() => {});

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 冲刷挂载/提交后的异步副作用 */
async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function queryOrThrow<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((item) => item.textContent?.includes(text));
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn;
}

/** 当前打开的弹窗内容（Radix Dialog 经 portal 渲染到 body） */
function dialogContent(): HTMLElement {
  return queryOrThrow<HTMLElement>(document.body, '[data-slot="dialog-content"]');
}

/** 点击元素（Radix Radio/DialogTrigger 监听 click） */
function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

/** 原生 setter + input 事件（React 受控输入，input/textarea 通用） */
function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** 最近一次 toast 文案 */
function lastToast(t: { mock: { calls: unknown[][] } }): string {
  return String(t.mock.calls.at(-1)?.[0]);
}

/** 打开页头「发送通知」弹窗 */
async function openDialog(container: HTMLElement): Promise<HTMLElement> {
  clickEl(findButton(container, "发送通知"));
  await settle(1);
  return dialogContent();
}

function fillMessage(dialog: HTMLElement, title: string, body: string) {
  setValue(queryOrThrow<HTMLInputElement>(dialog, "#send-notification-title"), title);
  setValue(queryOrThrow<HTMLTextAreaElement>(dialog, "#send-notification-body"), body);
}

function submitButton(dialog: HTMLElement): HTMLButtonElement {
  return findButton(dialog, "发送");
}

/** 关键词防抖搜索需要越过 300ms */
async function waitForSearch() {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, 350);
  await act(async () => {
    await promise;
  });
  await settle(1);
}

/** 在已展开的 Select 下拉里选中选项 */
function clickOption(optionText: string) {
  const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find((item) =>
    item.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`未找到下拉选项：${optionText}`);
  act(() => {
    option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  onSent.mockClear();
  mockSend.mockReset();
  mockListRoles.mockReset();
  mockListUsers.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockSend.mockResolvedValue({ ok: true, data: { created: 3 } });
  mockListRoles.mockResolvedValue({ ok: true, data: [{ id: "r1", name: "teacher" }] });
  mockListUsers.mockResolvedValue({
    ok: true,
    data: {
      items: [{ id: "u1", name: "张三", email: "zhangsan@example.com" }],
      total: 1,
      page: 1,
      pageSize: 10,
    },
  });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("SendNotificationDialog（A10 发送通知弹窗）", () => {
  it("打开后渲染标题、说明与默认受众/级别，发送按钮因内容为空而禁用", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));

    const dialog = await openDialog(container);

    expect(dialog.textContent).toContain("发送通知");
    expect(dialog.textContent).toContain("向全体用户、指定角色或指定用户发送站内通知");
    expect(queryOrThrow<HTMLElement>(dialog, "#send-audience-all").getAttribute("aria-checked")).toBe("true");
    expect(queryOrThrow<HTMLElement>(dialog, "#send-level-info").getAttribute("aria-checked")).toBe("true");
    expect(submitButton(dialog).disabled).toBe(true);
    expect(mockListRoles).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("标题与正文都填写后才允许发送，且带长度上限", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    const title = queryOrThrow<HTMLInputElement>(dialog, "#send-notification-title");
    const body = queryOrThrow<HTMLTextAreaElement>(dialog, "#send-notification-body");
    expect(title.maxLength).toBe(100);
    expect(body.maxLength).toBe(2000);

    setValue(title, "   ");
    setValue(body, "内容");
    expect(submitButton(dialog).disabled).toBe(true);

    setValue(title, "系统升级");
    expect(submitButton(dialog).disabled).toBe(false);
    unmount();
  });

  it("全体用户发送成功：按 trim 后内容提交，提示实际人数并关闭弹窗", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    fillMessage(dialog, "  系统升级通知  ", "  今晚 23:00 起升级  ");
    clickEl(queryOrThrow(dialog, "#send-level-critical"));
    await act(async () => {
      submitButton(dialog).click();
    });
    await settle();

    expect(mockSend).toHaveBeenCalledWith({
      title: "系统升级通知",
      body: "今晚 23:00 起升级",
      audience: { kind: "all" },
      level: "critical",
    });
    expect(lastToast(mockToastSuccess)).toBe("已发送给 3 位用户");
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    unmount();
  });

  it("send 返回 ok 但缺少 created 时提示 0 位用户（不显示 NaN）", async () => {
    mockSend.mockResolvedValue({ ok: true, data: {} });
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    fillMessage(dialog, "维护通知", "周六维护");
    await act(async () => {
      submitButton(dialog).click();
    });
    await settle();

    expect(lastToast(mockToastSuccess)).toBe("已发送给 0 位用户");
    unmount();
  });

  it("发送失败且无错误消息时回退字典文案，保留输入不关闭", async () => {
    mockSend.mockResolvedValue({ ok: false, error: null });
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    fillMessage(dialog, "安全提醒", "请立即修改密码");
    await act(async () => {
      submitButton(dialog).click();
    });
    await settle();

    expect(lastToast(mockToastError)).toBe("发送失败，请稍后重试");
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(onSent).not.toHaveBeenCalled();
    const reopened = dialogContent();
    expect(queryOrThrow<HTMLInputElement>(reopened, "#send-notification-title").value).toBe("安全提醒");
    expect(queryOrThrow<HTMLTextAreaElement>(reopened, "#send-notification-body").value).toBe("请立即修改密码");
    expect(submitButton(reopened).disabled).toBe(false);
    unmount();
  });

  it("指定角色未选角色时不可发送，选中后按 role 提交", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    clickEl(queryOrThrow(dialog, "#send-audience-role"));
    await settle(1);
    expect(queryOrThrow(dialog, "#send-notification-role").textContent).toContain("角色");

    fillMessage(dialog, "教学任务", "本周课程安排已更新");
    expect(submitButton(dialog).disabled).toBe(true);

    clickEl(queryOrThrow(dialog, "#send-notification-role"));
    await settle(1);
    clickOption("teacher");
    await settle(1);
    expect(queryOrThrow(dialog, "#send-notification-role").textContent).toContain("teacher");
    expect(submitButton(dialog).disabled).toBe(false);

    await act(async () => {
      submitButton(dialog).click();
    });
    await settle();
    expect(mockSend).toHaveBeenCalledWith({
      title: "教学任务",
      body: "本周课程安排已更新",
      audience: { kind: "role", role: "teacher" },
      level: "info",
    });
    unmount();
  });

  it("指定用户：仅输入关键词仍不可发送，选中候选项后才可发送", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    clickEl(queryOrThrow(dialog, "#send-audience-user"));
    await settle(1);
    fillMessage(dialog, "专属提醒", "请尽快完成认证");
    setValue(queryOrThrow<HTMLInputElement>(dialog, "#send-notification-user"), "张");
    expect(submitButton(dialog).disabled).toBe(true);

    await waitForSearch();
    expect(mockListUsers).toHaveBeenCalledWith({ keyword: "张", page: 1, pageSize: 10 });
    const option = queryOrThrow<HTMLButtonElement>(dialog, "ul button");
    expect(option.textContent).toBe("张三（zhangsan@example.com）");
    clickEl(option);
    await settle(1);
    expect(submitButton(dialog).disabled).toBe(false);

    await act(async () => {
      submitButton(dialog).click();
    });
    await settle();
    expect(mockSend).toHaveBeenCalledWith({
      title: "专属提醒",
      body: "请尽快完成认证",
      audience: { kind: "user", userId: "u1" },
      level: "info",
    });
    unmount();
  });

  it("用户搜索无结果时展示空态文案", async () => {
    mockListUsers.mockResolvedValue({ ok: true, data: { items: [], total: 0, page: 1, pageSize: 10 } });
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    clickEl(queryOrThrow(dialog, "#send-audience-user"));
    await settle(1);
    setValue(queryOrThrow<HTMLInputElement>(dialog, "#send-notification-user"), "不存在");
    await waitForSearch();

    expect(dialog.textContent).toContain("未找到匹配用户");
    expect(dialog.querySelector("ul button")).toBeNull();
    unmount();
  });

  it("取消后关闭弹窗并重置：再次打开是空表单", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    fillMessage(dialog, "草稿标题", "草稿正文");
    clickEl(findButton(dialog, "取消"));
    await settle(1);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();

    const reopened = await openDialog(container);
    expect(queryOrThrow<HTMLInputElement>(reopened, "#send-notification-title").value).toBe("");
    expect(queryOrThrow<HTMLTextAreaElement>(reopened, "#send-notification-body").value).toBe("");
    expect(submitButton(reopened).disabled).toBe(true);
    expect(onSent).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
    unmount();
  });

  it("发送成功后再次打开为空表单且角色目录只加载一次", async () => {
    const { container, unmount } = renderComponent(React.createElement(SendNotificationDialog, { onSent }));
    const dialog = await openDialog(container);

    fillMessage(dialog, "一次性通知", "内容");
    await act(async () => {
      submitButton(dialog).click();
    });
    await settle();
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();

    const reopened = await openDialog(container);
    expect(queryOrThrow<HTMLInputElement>(reopened, "#send-notification-title").value).toBe("");
    expect(mockListRoles).toHaveBeenCalledTimes(1);
    unmount();
  });
});
