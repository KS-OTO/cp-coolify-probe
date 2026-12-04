/// <reference lib="dom" />

/**
 * 用户故事：
 * A10 消息通知管理页：
 * 作为管理员访问 /admin/notifications 时，应看到本人通知列表
 * （标题/内容/类型/状态/时间/操作）；可按 全部/未读/已读 Tab 筛选；
 * 可将单条标记已读、一键全部已读；未读 Tab 展示未读数徽标；
 * 列表加载中/失败可重试/无数据三种状态均给出明确反馈，翻页可回到第一页。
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

/** admin-notifications 字典桩 */
const NOTIFICATIONS_DICT = {
  title: "消息通知",
  tabAll: "全部",
  tabUnread: "未读",
  tabRead: "已读",
  colTitle: "标题",
  colContent: "内容",
  colType: "类型",
  colStatus: "状态",
  colTime: "时间",
  colActions: "操作",
  typeSystem: "系统",
  typeSecurity: "安全",
  typeTodo: "待办",
  statusUnread: "未读",
  statusRead: "已读",
  actionMarkRead: "标为已读",
  markAllRead: "全部已读",
  msgMarkedRead: "已标记为已读",
  msgMarkedAllRead: "已全部标记为已读",
  msgLoadFailed: "通知加载失败",
  msgMarkFailed: "操作失败，请稍后重试",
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

/** admin-pages 字典桩（公共层 ListPagination 也读它） */
const SHARED_DICT = {
  "admin-pages.loading": "加载中...",
  "admin-pages.queryFailed": "查询失败",
  "admin-pages.retry": "重试",
  "admin-pages.search": "搜索",
  "admin-pages.all": "全部",
  "admin-pages.allUsers": "全部用户",
  "admin-pages.allRoles": "全部角色",
  "admin-pages.previousPage": "上一页",
  "admin-pages.nextPage": "下一页",
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
  "admin-pages.reset": "重置",
  "admin-pages.resetting": "重置中...",
  "admin-pages.deleting": "删除中...",
};

/** semantic 字典桩（LoadingState / EmptyState / StatusTag 读取） */
const SEMANTIC_DICT = {
  "semantic.emptyTitle": "暂无数据",
  "semantic.emptyDescription": "暂无可用数据，请稍后重试",
  "semantic.noResultTitle": "未找到匹配结果",
  "semantic.noResultDescription": "请尝试调整筛选条件",
  "semantic.forbiddenTitle": "暂无权限",
  "semantic.forbiddenDescription": "请联系管理员开通权限",
  "semantic.errorTitle": "加载失败",
  "semantic.errorDescription": "网络异常，请稍后重试",
  "semantic.loading": "加载中...",
  "semantic.retry": "重试",
  "semantic.statusRunning": "进行中",
  "semantic.statusError": "失败",
  "semantic.statusDisabled": "已禁用",
  "semantic.statusPending": "待处理",
  "semantic.statusSuccess": "成功",
};

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mock(() => {}), push: mock(() => {}), prefetch: mock(() => {}) }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-notifications") return NOTIFICATIONS_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    if (key === "semantic") return SEMANTIC_DICT;
    return {};
  },
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: () => "2026/08/01 10:00",
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "now",
  }),
}));

/** Server Action 返回值桩（仅用于本文件断言，不影响被测模块类型） */
type ActionResult = { ok: boolean; data?: unknown; error?: { message?: string } | null };

const mockList = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [], total: 0, unreadCount: 0 },
}));
const mockMarkRead = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockMarkAllRead = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { affected: 2 },
}));
const mockSend = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { created: 3 },
}));
const mockListRoles = mock(async (): Promise<ActionResult> => ({
  ok: true,
  data: [{ id: "r1", name: "teacher", description: null, permissions: [] }],
}));
const mockListUsers = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [{ id: "u1", name: "张三", email: "zhangsan@example.com" }], total: 1, page: 1, pageSize: 10 },
}));
const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});

mock.module("@/actions/notifications", () => ({
  adminListNotifications: mockList,
  adminMarkNotificationRead: mockMarkRead,
  adminMarkAllNotificationsRead: mockMarkAllRead,
  adminSendNotification: mockSend,
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));
mock.module("@/actions/users", () => ({ adminListUsers: mockListUsers }));

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

const { default: NotificationsPage } = await import("./page");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------

const UNREAD_ITEM = {
  id: "n1",
  type: "security",
  title: "新设备登录",
  content: "检测到新设备登录您的账号，请注意安全",
  link: null,
  isRead: false,
  createdAt: "2026-08-01T02:00:00.000Z",
};
const READ_ITEM = {
  id: "n2",
  type: "system",
  title: "系统维护公告",
  content: "系统将于本周六 02:00-04:00 进行维护",
  link: null,
  isRead: true,
  createdAt: "2026-07-30T08:00:00.000Z",
};

/** 列表页数据桩（统一补齐分页字段） */
function listData(items: unknown[], extra?: { total?: number; unreadCount?: number }): ActionResult {
  return {
    ok: true,
    data: {
      items,
      total: extra?.total ?? items.length,
      page: 1,
      pageSize: 20,
      unreadCount: extra?.unreadCount ?? 0,
    },
  };
}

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

/** 冲刷挂载后的异步数据加载（load 为 async） */
async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

/** 公共层分页按钮以 aria-label 暴露上一页/下一页 */
function findButtonByLabel(root: ParentNode, label: string): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

/** Radix Tabs 在 onMouseDown 时切换，需派发 mousedown 事件；仅匹配 role="tab" 按钮 */
function triggerTab(root: ParentNode, text: string) {
  const btn = Array.from(root.querySelectorAll('button[role="tab"]')).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  (btn as HTMLButtonElement).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
}

beforeEach(() => {
  mockList.mockReset();
  mockMarkRead.mockReset();
  mockMarkAllRead.mockReset();
  mockSend.mockReset();
  mockListRoles.mockReset();
  mockListUsers.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockList.mockResolvedValue(listData([], { unreadCount: 0 }));
  mockMarkRead.mockResolvedValue({ ok: true });
  mockMarkAllRead.mockResolvedValue({ ok: true, data: { affected: 2 } });
  mockSend.mockResolvedValue({ ok: true, data: { created: 3 } });
  mockListRoles.mockResolvedValue({
    ok: true,
    data: [{ id: "r1", name: "teacher", description: null, permissions: [] }],
  });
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

describe("NotificationsPage（A10 消息通知管理）", () => {
  it("首次加载后渲染列表数据：标题/内容/类型/状态/时间/行操作", async () => {
    mockList.mockResolvedValue(listData([UNREAD_ITEM, READ_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    expect(mockList).toHaveBeenCalledWith({ page: 1, pageSize: 20, status: "all" });
    expect(container.querySelector("[data-slot='table']")).not.toBeNull();
    expect(container.textContent).toContain("新设备登录");
    expect(container.textContent).toContain("系统维护公告");
    expect(container.textContent).toContain("安全");
    expect(container.textContent).toContain("系统");
    expect(container.textContent).toContain("2026/08/01 10:00");
    // 总数为 2 → 总页数 1，不渲染分页条
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("加载中展示骨架屏且不渲染分页条", async () => {
    mockList.mockImplementation(() => new Promise<ActionResult>(() => {}));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle(1);

    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("未读数大于 0 时未读 Tab 展示徽标，全部已读按钮可用", async () => {
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 3 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const badge = container.querySelector("[data-slot='badge'][data-variant='secondary']");
    expect(badge?.textContent).toBe("3");
    expect(findButton(container, "全部已读").disabled).toBe(false);
    unmount();
  });

  it("无未读时未读 Tab 不展示徽标，全部已读按钮禁用", async () => {
    mockList.mockResolvedValue(listData([READ_ITEM], { unreadCount: 0 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    expect(container.querySelector("[data-slot='badge'][data-variant='secondary']")).toBeNull();
    expect(findButton(container, "全部已读").disabled).toBe(true);
    unmount();
  });

  it("切换未读 Tab 后以 status=unread 重新请求并回到第 1 页", async () => {
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { total: 45, unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButtonByLabel(container, "下一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, status: "all" });

    await act(async () => {
      triggerTab(container, "未读");
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, status: "unread" });
    unmount();
  });

  it("列表为空时展示空态且不渲染分页条", async () => {
    mockList.mockResolvedValue(listData([], { total: 0 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    expect(container.textContent).toContain("暂无数据");
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("筛选 Tab 无结果时展示 no-result 空态", async () => {
    mockList.mockResolvedValue(listData([], { total: 0 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      triggerTab(container, "已读");
    });
    expect(container.textContent).toContain("未找到匹配结果");
    unmount();
  });

  it("查询失败（action 返回 ok:false）展示失败态与重试按钮", async () => {
    mockList.mockResolvedValue({ ok: false, error: { message: "查询异常" } });
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    expect(container.textContent).toContain("通知加载失败");
    expect(findButton(container, "重试")).toBeTruthy();
    unmount();
  });

  it("查询抛异常时展示失败态", async () => {
    mockList.mockRejectedValue(new Error("boom"));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    expect(container.textContent).toContain("通知加载失败");
    unmount();
  });

  it("点击重试重新请求并恢复列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: false, error: { message: "查询异常" } })
      .mockResolvedValueOnce(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "重试").click();
    });
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("新设备登录");
    unmount();
  });

  it("标记已读成功：调用 action、toast 成功并刷新列表", async () => {
    mockList
      .mockResolvedValueOnce(listData([UNREAD_ITEM], { unreadCount: 1 }))
      .mockResolvedValueOnce(listData([READ_ITEM], { unreadCount: 0 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "标为已读").click();
    });
    expect(mockMarkRead).toHaveBeenCalledWith("n1");
    expect(mockToastSuccess).toHaveBeenCalledWith("已标记为已读");
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("系统维护公告");
    unmount();
  });

  it("标记进行中该行按钮禁用", async () => {
    let resolveMark: ((value: ActionResult) => void) | undefined;
    mockMarkRead.mockImplementation(
      () =>
        new Promise<ActionResult>((resolve) => {
          resolveMark = resolve;
        }),
    );
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const markBtn = findButton(container, "标为已读");
    await act(async () => {
      markBtn.click();
    });
    expect(findButton(container, "标为已读").disabled).toBe(true);
    await act(async () => {
      resolveMark?.({ ok: true });
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("已标记为已读");
    unmount();
  });

  it("标记已读失败（带服务端 message）时 toast 服务端文案", async () => {
    mockMarkRead.mockResolvedValue({ ok: false, error: { message: "操作失败" } });
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "标为已读").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("操作失败");
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("标记已读失败（无 message）时回退兜底文案", async () => {
    mockMarkRead.mockResolvedValue({ ok: false });
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "标为已读").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("操作失败，请稍后重试");
    unmount();
  });

  it("标记已读抛异常时回退兜底文案", async () => {
    mockMarkRead.mockRejectedValue(new Error("boom"));
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "标为已读").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("操作失败，请稍后重试");
    unmount();
  });

  it("已读行不渲染标为已读操作", async () => {
    mockList.mockResolvedValue(listData([UNREAD_ITEM, READ_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const markButtons = Array.from(container.querySelectorAll("button")).filter((b) =>
      b.textContent?.includes("标为已读"),
    );
    expect(markButtons.length).toBe(1);
    unmount();
  });

  it("全部已读成功：调用 action、toast 成功并刷新列表", async () => {
    mockList
      .mockResolvedValueOnce(listData([UNREAD_ITEM], { unreadCount: 1 }))
      .mockResolvedValueOnce(listData([READ_ITEM], { unreadCount: 0 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "全部已读").click();
    });
    expect(mockMarkAllRead).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("已全部标记为已读");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("全部已读失败时 toast 服务端文案", async () => {
    mockMarkAllRead.mockResolvedValue({ ok: false, error: { message: "批量失败" } });
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "全部已读").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("批量失败");
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("全部已读抛异常时回退兜底文案", async () => {
    mockMarkAllRead.mockRejectedValue(new Error("boom"));
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    await act(async () => {
      findButton(container, "全部已读").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("操作失败，请稍后重试");
    unmount();
  });

  it("三种通知类型文案与未知类型兜底配色", async () => {
    mockList.mockResolvedValue(
      listData(
        [
          { ...UNREAD_ITEM, id: "t1", type: "system", title: "系统通知" },
          { ...UNREAD_ITEM, id: "t2", type: "security", title: "安全通知" },
          { ...UNREAD_ITEM, id: "t3", type: "todo", title: "待办通知" },
          { ...UNREAD_ITEM, id: "t4", type: "legacy", title: "未知类型通知" },
        ],
        { unreadCount: 4 },
      ),
    );
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const rowOf = (title: string) =>
      Array.from(container.querySelectorAll("tr")).find((tr) => tr.textContent?.includes(title)) as HTMLTableRowElement;
    const typeBadgeOf = (title: string) => rowOf(title).querySelector("[data-slot='badge']") as HTMLElement;

    expect(rowOf("系统通知").textContent).toContain("系统");
    expect(rowOf("安全通知").textContent).toContain("安全");
    expect(typeBadgeOf("待办通知").className).toContain("bg-warning/10");
    expect(typeBadgeOf("未知类型通知").textContent).toBe("待办");
    expect(typeBadgeOf("未知类型通知").className).toContain("bg-muted");
    unmount();
  });

  it("分页条：首页上一页禁用，下一页翻页后上一页可用", async () => {
    mockList.mockResolvedValue(listData([UNREAD_ITEM], { total: 45, unreadCount: 1 }));
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    expect(container.textContent).toContain("1 / 3");
    expect(findButtonByLabel(container, "上一页")?.disabled).toBe(true);
    expect(findButtonByLabel(container, "下一页")?.disabled).toBe(false);

    await act(async () => {
      findButtonByLabel(container, "下一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, status: "all" });
    expect(container.textContent).toContain("2 / 3");
    expect(findButtonByLabel(container, "上一页")?.disabled).toBe(false);

    await act(async () => {
      findButtonByLabel(container, "上一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, status: "all" });
    expect(container.textContent).toContain("1 / 3");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 发送通知弹窗：DOM 探针（Dialog 经 portal 渲染到 body）
// ---------------------------------------------------------------------------

/** 取元素，缺失即抛错（避免测试里散落非空断言） */
function queryOrThrow<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

/** 当前打开的弹窗内容 */
function dialogContent(): HTMLElement {
  return queryOrThrow<HTMLElement>(document.body, '[data-slot="dialog-content"]');
}

/** 点击元素（Radix Checkbox/Radio/DialogTrigger 监听 click） */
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

/** 在已展开的 Select 下拉里选中选项 */
async function clickOption(optionText: string) {
  const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find((o) =>
    o.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`未找到下拉选项：${optionText}`);
  act(() => {
    option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle(1);
}

/** Radix Select：click 触发器 → 选中选项 */
async function selectOption(trigger: Element, optionText: string) {
  clickEl(trigger);
  await settle(1);
  await clickOption(optionText);
}

/** 最近一次 toast 文案 */
function lastToast(t: { mock: { calls: unknown[][] } }): string {
  return String(t.mock.calls.at(-1)?.[0]);
}

/** 打开页头「发送通知」弹窗 */
async function openSendDialog(container: HTMLElement): Promise<HTMLElement> {
  clickEl(findButton(container, "发送通知"));
  await settle(1);
  return dialogContent();
}

/** 填写弹窗标题/正文 */
function fillSendForm(dialog: HTMLElement, title: string, body: string) {
  setValue(queryOrThrow<HTMLInputElement>(dialog, "#send-notification-title"), title);
  setValue(queryOrThrow<HTMLTextAreaElement>(dialog, "#send-notification-body"), body);
}

/** 点击弹窗底部「发送」按钮 */
async function submitSendForm(dialog: HTMLElement) {
  await act(async () => {
    findButton(dialog, "发送").click();
  });
  await settle();
}

describe("SendNotificationDialog（A10 后台发送通知）", () => {
  it("全体用户：提交入参、提示实际接收人数、关闭弹窗并刷新列表", async () => {
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();
    expect(mockList).toHaveBeenCalledTimes(1);

    const dialog = await openSendDialog(container);
    expect(dialog.textContent).toContain("向全体用户、指定角色或指定用户发送站内通知");
    expect(dialog.textContent).toContain("普通");
    expect(mockListRoles).toHaveBeenCalledTimes(1);

    fillSendForm(dialog, "系统升级通知", "今晚 23:00 起升级，期间只读");
    await submitSendForm(dialog);

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith({
      title: "系统升级通知",
      body: "今晚 23:00 起升级，期间只读",
      audience: { kind: "all" },
      level: "info",
    });
    expect(lastToast(mockToastSuccess)).toBe("已发送给 3 位用户");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("发送失败：提示错误、保留输入且不关闭弹窗", async () => {
    mockSend.mockResolvedValue({ ok: false, error: { message: "权限不足" } });
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const dialog = await openSendDialog(container);
    fillSendForm(dialog, "安全提醒", "检测到异常登录，请立即修改密码");
    await submitSendForm(dialog);

    expect(lastToast(mockToastError)).toBe("权限不足");
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockList).toHaveBeenCalledTimes(1);
    const reopened = dialogContent();
    expect(queryOrThrow<HTMLInputElement>(reopened, "#send-notification-title").value).toBe("安全提醒");
    expect(queryOrThrow<HTMLTextAreaElement>(reopened, "#send-notification-body").value).toBe(
      "检测到异常登录，请立即修改密码",
    );
    unmount();
  });

  it("指定角色：选择角色后按 role 受众发送（级别 warning）", async () => {
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const dialog = await openSendDialog(container);
    clickEl(queryOrThrow(dialog, "#send-audience-role"));
    await settle(1);
    const roleTrigger = queryOrThrow(dialog, "#send-notification-role");
    await selectOption(roleTrigger, "teacher");
    expect(roleTrigger.textContent).toContain("teacher");
    clickEl(queryOrThrow(dialog, "#send-level-warning"));
    fillSendForm(dialog, "教学任务", "本周课程安排已更新");
    await submitSendForm(dialog);

    expect(mockSend).toHaveBeenCalledWith({
      title: "教学任务",
      body: "本周课程安排已更新",
      audience: { kind: "role", role: "teacher" },
      level: "warning",
    });
    unmount();
  });

  it("指定用户：关键词防抖搜索后选中用户，按 user 受众发送", async () => {
    const { container, unmount } = renderComponent(React.createElement(NotificationsPage));
    await settle();

    const dialog = await openSendDialog(container);
    clickEl(queryOrThrow(dialog, "#send-audience-user"));
    await settle(1);
    setValue(queryOrThrow<HTMLInputElement>(dialog, 'input[aria-label="用户"]'), "张");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    await settle(1);

    expect(mockListUsers).toHaveBeenCalledWith({ keyword: "张", page: 1, pageSize: 10 });
    clickEl(queryOrThrow(dialog, "ul button"));
    await settle(1);
    fillSendForm(dialog, "专属提醒", "请尽快完成认证");
    await submitSendForm(dialog);

    expect(mockSend).toHaveBeenCalledWith({
      title: "专属提醒",
      body: "请尽快完成认证",
      audience: { kind: "user", userId: "u1" },
      level: "info",
    });
    unmount();
  });
});
