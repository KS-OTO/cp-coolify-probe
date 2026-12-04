/// <reference lib="dom" />

/**
 * 用户故事：
 * A10 登录日志审计页：
 * 作为管理员访问 /admin/audit/login-log 时，应看到登录日志列表
 * （用户 ID/邮箱/IP/User-Agent/结果/失败原因/时间）；可按用户与登录结果筛选，
 * 列表加载中/失败可重试/无数据/筛选无命中四种状态均给出明确反馈，
 * 翻页可前后移动且在第 1 页禁用上一页。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* ok */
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

/** admin-login-log 字典桩 */
const LOGIN_LOG_DICT = {
  title: "登录日志",
  colUserId: "用户 ID",
  colEmail: "邮箱",
  colIp: "IP",
  colUserAgent: "User-Agent",
  colResult: "结果",
  resultSuccess: "成功",
  resultFailed: "失败",
  colFailReason: "失败原因",
  colTime: "时间",
  groupAccount: "账号信息",
  groupClient: "网络与终端",
  groupOutcome: "结果与时间",
};

/** admin-pages 字典桩（公共层 ListToolbar / ListPagination / UserFilterSelect 也读它） */
const SHARED_DICT = {
  "admin-pages.loading": "加载中...",
  "admin-pages.queryFailed": "查询失败",
  "admin-pages.retry": "重试",
  "admin-pages.search": "搜索",
  "admin-pages.reset": "重置",
  "admin-pages.all": "全部",
  "admin-pages.allUsers": "全部用户",
  "admin-pages.detail": "详情",
  "admin-pages.detailDescription": "查看该条记录的完整字段信息",
  "admin-pages.copy": "复制",
  "admin-pages.copied": "已复制",
  "admin-pages.copyFailed": "复制失败",
  "admin-pages.close": "关闭",
  "admin-pages.previousPage": "上一页",
  "admin-pages.nextPage": "下一页",
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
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
    if (key === "admin-login-log") return LOGIN_LOG_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    if (key === "semantic") return SEMANTIC_DICT;
    return {};
  },
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: () => "2026/07/01 00:00",
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "now",
  }),
}));

const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

/** Server Action 返回值桩（仅用于本文件断言，不影响被测模块类型） */
type ActionResult = { ok: boolean; data?: unknown; error?: { message?: string } | null };

const mockList = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [], total: 0 },
}));
mock.module("@/actions/audit", () => ({
  adminListLoginLogs: mockList,
  adminListOperationLogs: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
}));

const mockListUsers = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [{ id: "u1", name: "Alice", email: "alice@example.com" }], total: 1 },
}));
const mockGetUser = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true, data: null }));
mock.module("@/actions/users", () => ({ adminListUsers: mockListUsers, adminGetUser: mockGetUser }));

const { default: LoginLogPage } = await import("./page");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------

const SUCCESS_ITEM = {
  id: "l1",
  userId: "u1",
  email: "alice@example.com",
  ip: "127.0.0.1",
  userAgent: "Mozilla/5.0",
  result: "success",
  failReason: null,
  createdAt: "2026-07-01T00:00:00.000Z",
};

/** 字段缺失行：空值统一占位 "-" */
const FAILED_ITEM = {
  id: "l2",
  userId: null,
  email: null,
  ip: null,
  userAgent: null,
  result: "failed",
  failReason: "密码错误",
  createdAt: "2026-07-02T00:00:00.000Z",
};

/** 登录日志列表返回值桩 */
function listData(items: unknown[], total = items.length): ActionResult {
  return { ok: true, data: { items, total, page: 1, pageSize: 20 } };
}

/** 挂载但不等待异步加载（用于断言加载态） */
async function mount(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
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

/** 冲刷 effect 内的异步数据加载（load 为 async） */
async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn as HTMLButtonElement;
}

/** 公共层分页按钮以 aria-label 暴露上一页/下一页 */
function findButtonByLabel(root: ParentNode, label: string): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

/** Radix Select 选项：pointerdown/up + click 触发选中 */
async function pickOption(optionText: string) {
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

/** 选择第 index 个 Radix Select 的选项（#125 后唯一 combobox = 登录结果） */
async function selectFilter(container: ParentNode, index: number, optionText: string) {
  const triggers = Array.from(container.querySelectorAll<HTMLElement>(`[role="combobox"]`));
  clickEl(triggers[index]);
  await settle(1);
  await pickOption(optionText);
}

/** 填写用户筛选输入框并等待防抖提交（#125：防抖回调包 act 内，防状态更新逃逸） */
async function fillUserFilter(container: ParentNode, value: string) {
  const el = container.querySelector<HTMLInputElement>("#login-user-filter");
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el?.dispatchEvent(new Event("input", { bubbles: true }));
  await act(async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, 350);
    await promise;
  });
}

beforeEach(() => {
  mockList.mockReset();
  mockListUsers.mockReset();
  mockGetUser.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockList.mockResolvedValue(listData([], 0));
  mockListUsers.mockResolvedValue({
    ok: true,
    data: { items: [{ id: "u1", name: "Alice", email: "alice@example.com" }], total: 1 },
  });
  mockGetUser.mockResolvedValue({ ok: true, data: null });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("LoginLogPage（A10 登录日志审计）", () => {
  it("首次加载渲染 7 列日志数据（含空字段占位与结果状态标签）", async () => {
    mockList.mockResolvedValue(listData([SUCCESS_ITEM, FAILED_ITEM], 2));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    expect(mockList).toHaveBeenCalledWith({ page: 1, pageSize: 20, userId: undefined });
    const headers = Array.from(container.querySelectorAll("th")).map((th) => th.textContent);
    expect(headers).toEqual(["用户 ID", "邮箱", "IP", "User-Agent", "结果", "失败原因", "时间", "详情"]);

    const rows = Array.from(container.querySelectorAll("tbody tr"));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("u1");
    expect(rows[0].textContent).toContain("alice@example.com");
    expect(rows[0].textContent).toContain("127.0.0.1");
    expect(rows[0].textContent).toContain("Mozilla/5.0");
    expect(rows[0].textContent).toContain("成功");
    expect(container.textContent).toContain("2026/07/01 00:00");
    // 失败行：空字段占位 "-"，失败原因原样展示
    expect(rows[1].textContent).toContain("-");
    expect(rows[1].textContent).toContain("失败");
    expect(rows[1].textContent).toContain("密码错误");
    // 总数 2 → 1 页，不渲染分页条
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("加载中展示骨架屏且不渲染表格与分页条", async () => {
    mockList.mockImplementation(() => new Promise<ActionResult>(() => {}));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle(1);

    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("无数据时展示空态（非筛选态）", async () => {
    mockList.mockResolvedValue(listData([], 0));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    expect(container.textContent).toContain("暂无数据");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    unmount();
  });

  it("查询失败（action 返回 ok:false）展示可重试错误态并 toast 服务端文案", async () => {
    mockList.mockResolvedValue({ ok: false, error: { message: "登录日志查询异常" } });
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("登录日志查询异常");
    expect(container.textContent).toContain("查询失败");
    expect(findButton(container, "重试")).toBeTruthy();
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    unmount();
  });

  it("查询抛异常时回退兜底 toast 并展示错误态", async () => {
    mockList.mockRejectedValue(new Error("boom"));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("查询失败");
    expect(container.textContent).toContain("查询失败");
    unmount();
  });

  it("点击重试重新请求并恢复列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: false, error: { message: "登录日志查询异常" } })
      .mockResolvedValueOnce(listData([SUCCESS_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    await act(async () => {
      findButton(container, "重试").click();
    });
    await settle();

    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("alice@example.com");
    unmount();
  });

  it("登录结果筛选无命中时展示无结果态（客户端筛选，不重新请求）", async () => {
    mockList.mockResolvedValue(listData([SUCCESS_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    await selectFilter(container, 0, "失败");
    expect(container.textContent).toContain("未找到匹配结果");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("用户筛选变更：回到第 1 页并以 userId 重新请求", async () => {
    mockList.mockResolvedValue(listData([SUCCESS_ITEM], 45));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    await act(async () => {
      findButtonByLabel(container, "下一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, userId: undefined });

    await fillUserFilter(container, "u1");
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, userId: "u1" });
    unmount();
  });

  it("详情按钮打开抽屉展示完整字段（#126：userAgent 等宽字段入抽屉）并支持关闭", async () => {
    mockList.mockResolvedValue(listData([SUCCESS_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    await act(async () => {
      findButton(container, "详情").click();
    });
    await settle(1);
    expect(document.body.textContent).toContain("详情");
    expect(document.body.textContent).toContain("Mozilla/5.0");
    // Escape 关闭抽屉 → onOpenChange(false) → 抽屉字段移出文档
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    unmount();
  });

  it("详情抽屉按分组展示字段：分组标题、空值占位 —、无障碍标题/描述", async () => {
    mockList.mockResolvedValue(listData([FAILED_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    await act(async () => {
      findButton(container, "详情").click();
    });
    await settle(1);

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    // 字段分组（账号 / 网络与终端 / 结果与时间）
    expect(dialog?.textContent).toContain("账号信息");
    expect(dialog?.textContent).toContain("网络与终端");
    expect(dialog?.textContent).toContain("结果与时间");
    // 空值统一占位 —（userId / email / ip / userAgent 均缺失）
    const values = Array.from(dialog?.querySelectorAll("dd") ?? []).map((dd) => dd.textContent?.trim());
    expect(values.filter((value) => value === "—").length).toBeGreaterThanOrEqual(4);
    expect(dialog?.textContent).toContain("密码错误");
    // 无障碍：标题 + 描述关联
    expect(dialog?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog?.getAttribute("aria-describedby")).toBeTruthy();
    expect(dialog?.querySelector("[data-slot='drawer-description']")?.textContent).toBe("查看该条记录的完整字段信息");
    unmount();
  });

  it("分页条：首页上一页禁用，下一页翻页后上一页可用并可返回", async () => {
    mockList.mockResolvedValue(listData([SUCCESS_ITEM], 45));
    const { container, unmount } = await mount(React.createElement(LoginLogPage));
    await settle();

    expect(container.textContent).toContain("1 / 3");
    expect(findButtonByLabel(container, "上一页")?.disabled).toBe(true);
    expect(findButtonByLabel(container, "下一页")?.disabled).toBe(false);

    await act(async () => {
      findButtonByLabel(container, "下一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, userId: undefined });
    expect(container.textContent).toContain("2 / 3");
    expect(findButtonByLabel(container, "上一页")?.disabled).toBe(false);

    await act(async () => {
      findButtonByLabel(container, "上一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, userId: undefined });
    expect(container.textContent).toContain("1 / 3");
    unmount();
  });
});
