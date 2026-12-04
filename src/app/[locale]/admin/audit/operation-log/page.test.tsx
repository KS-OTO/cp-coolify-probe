/// <reference lib="dom" />

/**
 * 用户故事：
 * A09 操作日志审计页：
 * 作为管理员访问 /admin/audit/operation-log 时，应看到写操作日志列表
 * （用户 ID/操作人/类型/目标资源/摘要/IP/时间）；可按用户与操作类型筛选，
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

/** admin-operation-log 字典桩 */
const OP_LOG_DICT = {
  title: "操作日志",
  colUserId: "用户 ID",
  colOperator: "操作人",
  colType: "操作类型",
  colStatus: "状态",
  colTarget: "目标资源",
  colTargetId: "目标 ID",
  colSummary: "摘要",
  colIp: "IP",
  colRequestId: "请求 ID",
  colActorRole: "操作者角色",
  colSource: "写入来源",
  colErrorCode: "错误码",
  colMetadata: "元信息",
  colTime: "时间",
  statusSuccess: "成功",
  statusError: "失败",
  groupOperation: "操作信息",
  groupTarget: "目标对象",
  groupRequest: "请求信息",
  groupPayload: "载荷与元信息",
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
  "admin-pages.previousPage": "上一页",
  "admin-pages.nextPage": "下一页",
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
  "admin-pages.deleting": "删除中...",
  "admin-pages.detail": "详情",
  "admin-pages.detailDescription": "查看该条记录的完整字段信息",
  "admin-pages.copy": "复制",
  "admin-pages.copied": "已复制",
  "admin-pages.copyFailed": "复制失败",
  "admin-pages.close": "关闭",
};

/** semantic 字典桩（LoadingState / EmptyState 读取） */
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
    if (key === "admin-operation-log") return OP_LOG_DICT;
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
  adminListLoginLogs: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
  adminListOperationLogs: mockList,
}));

const mockListUsers = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [{ id: "u1", name: "Alice", email: "alice@example.com" }], total: 1 },
}));
const mockGetUser = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true, data: null }));
mock.module("@/actions/users", () => ({ adminListUsers: mockListUsers, adminGetUser: mockGetUser }));

const { default: OperationLogPage } = await import("./page");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------

const CREATE_ITEM = {
  id: "o1",
  userId: "u1",
  userName: "管理员",
  operationType: "role.create",
  targetResource: "role",
  targetId: "r1",
  summary: "创建角色",
  ip: "127.0.0.1",
  requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
  actorRole: "admin",
  status: "success",
  errorCode: null,
  metadata: { channel: "admin-console" },
  source: "orpc",
  createdAt: "2026-07-01T00:00:00.000Z",
};

/** 未知操作类型 + 空字段行：类型回退中性配色，空值统一占位 "-" */
const UNKNOWN_ITEM = {
  id: "o2",
  userId: null,
  userName: null,
  operationType: "LEGACY",
  targetResource: null,
  targetId: null,
  summary: null,
  ip: null,
  requestId: null,
  actorRole: null,
  status: "success",
  errorCode: null,
  metadata: null,
  source: "legacy",
  createdAt: "2026-07-02T00:00:00.000Z",
};

/** 失败行：status=error + errorCode，管理端需一眼可见 */
const ERROR_ITEM = {
  id: "o3",
  userId: "u1",
  userName: "管理员",
  operationType: "users.delete",
  targetResource: "users",
  targetId: "u9",
  summary: "oRPC DELETE /users",
  ip: "127.0.0.1",
  requestId: "4f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b6d",
  actorRole: "admin",
  status: "error",
  errorCode: "FORBIDDEN",
  metadata: null,
  source: "orpc",
  createdAt: "2026-07-03T00:00:00.000Z",
};

/** 操作日志列表返回值桩（distinctTypes = 筛选下拉数据源） */
function listData(items: unknown[], total = items.length, distinctTypes?: string[]): ActionResult {
  return {
    ok: true,
    data: {
      items,
      total,
      page: 1,
      pageSize: 20,
      ...(distinctTypes ? { distinctTypes } : {}),
    },
  };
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

/** 选择第 index 个 Radix Select 的选项（#125 后唯一 combobox = 操作类型） */
async function selectFilter(container: ParentNode, index: number, optionText: string) {
  const triggers = Array.from(container.querySelectorAll<HTMLElement>(`[role="combobox"]`));
  clickEl(triggers[index]);
  await settle(1);
  await pickOption(optionText);
}

/** 填写用户筛选输入框并等待防抖提交（#125：防抖回调包 act 内，防状态更新逃逸） */
async function fillUserFilter(container: ParentNode, value: string) {
  const el = container.querySelector<HTMLInputElement>("#op-user-filter");
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el?.dispatchEvent(new Event("input", { bubbles: true }));
  await act(async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, 350);
    await promise;
  });
}

/** 打开第 index 个下拉并返回选项文案列表 */
async function openOptions(container: ParentNode, index: number): Promise<string[]> {
  const triggers = Array.from(container.querySelectorAll<HTMLElement>('[role="combobox"]'));
  clickEl(triggers[index]);
  await settle(1);
  return Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).map((o) => o.textContent ?? "");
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

describe("OperationLogPage（A09 操作日志审计）", () => {
  it("首次加载渲染日志数据（含类型/状态徽章与空字段占位）", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM, UNKNOWN_ITEM], 2));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    expect(mockList).toHaveBeenCalledWith({ page: 1, pageSize: 20, userId: undefined });
    const headers = Array.from(container.querySelectorAll("th")).map((th) => th.textContent);
    expect(headers).toEqual(["用户 ID", "操作人", "操作类型", "状态", "目标资源", "摘要", "IP", "时间", "详情"]);

    const rows = Array.from(container.querySelectorAll("tbody tr"));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("u1");
    expect(rows[0].textContent).toContain("管理员");
    expect(rows[0].textContent).toContain("role.create");
    expect(rows[0].textContent).toContain("成功");
    expect(rows[0].textContent).toContain("role");
    expect(rows[0].textContent).toContain("创建角色");
    expect(rows[0].textContent).toContain("127.0.0.1");
    expect(container.textContent).toContain("2026/07/01 00:00");

    // 已登记动作（新词表取 .action 后缀）走专属配色，未登记类型回退中性配色
    const badges = Array.from(container.querySelectorAll<HTMLElement>("[data-slot='badge']"));
    expect(badges[0].textContent).toBe("role.create");
    expect(badges[0].className).toContain("bg-success/10");
    expect(badges[1].textContent).toBe("成功");
    expect(badges[1].className).toContain("bg-success/10");
    expect(badges[2].textContent).toBe("LEGACY");
    expect(badges[2].className).toContain("bg-muted");
    // 空字段占位
    expect(rows[1].textContent).toContain("-");
    // 总数 2 → 1 页，不渲染分页条
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("操作类型下拉来自接口 distinctTypes（含历史 CRUD 兼容值）", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 1, ["CREATE", "role.create", "user.update"]));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    const options = await openOptions(container, 0);
    expect(options).toEqual(["全部", "CREATE", "role.create", "user.update"]);
    unmount();
  });

  it("接口未返回 distinctTypes（旧部署/空库）→ 回退历史 CRUD 词表", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    const options = await openOptions(container, 0);
    expect(options).toEqual(["全部", "CREATE", "UPDATE", "DELETE", "LOGIN", "LOGOUT", "REVOKE"]);
    unmount();
  });

  it("失败操作行可见：status=error 徽章 + 详情展示 errorCode/metadata/请求 ID", async () => {
    mockList.mockResolvedValue(listData([ERROR_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    const row = container.querySelector("tbody tr");
    expect(row?.textContent).toContain("users.delete");
    expect(row?.textContent).toContain("失败");
    const statusBadge = Array.from(container.querySelectorAll<HTMLElement>("[data-slot='badge']"))[1];
    expect(statusBadge.className).toContain("bg-destructive/10");

    await act(async () => {
      findButton(container, "详情").click();
    });
    await settle(1);
    expect(document.body.textContent).toContain("FORBIDDEN");
    expect(document.body.textContent).toContain("4f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b6d");
    expect(document.body.textContent).toContain("orpc");
    unmount();
  });

  it("加载中展示骨架屏且不渲染表格与分页条", async () => {
    mockList.mockImplementation(() => new Promise<ActionResult>(() => {}));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle(1);

    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("无数据时展示空态（非筛选态）", async () => {
    mockList.mockResolvedValue(listData([], 0));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    expect(container.textContent).toContain("暂无数据");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    unmount();
  });

  it("查询失败（action 返回 ok:false）展示可重试错误态并 toast 服务端文案", async () => {
    mockList.mockResolvedValue({ ok: false, error: { message: "操作日志查询异常" } });
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("操作日志查询异常");
    expect(container.textContent).toContain("查询失败");
    expect(findButton(container, "重试")).toBeTruthy();
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    unmount();
  });

  it("查询抛异常时回退兜底 toast 并展示错误态", async () => {
    mockList.mockRejectedValue(new Error("boom"));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("查询失败");
    expect(container.textContent).toContain("查询失败");
    unmount();
  });

  it("点击重试重新请求并恢复列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: false, error: { message: "操作日志查询异常" } })
      .mockResolvedValueOnce(listData([CREATE_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    await act(async () => {
      findButton(container, "重试").click();
    });
    await settle();

    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("创建角色");
    unmount();
  });

  it("操作类型筛选无命中时展示无结果态（客户端筛选，不重新请求）", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    await selectFilter(container, 0, "DELETE");
    expect(container.textContent).toContain("未找到匹配结果");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("用户筛选变更：回到第 1 页并以 userId 重新请求", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 45));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    await act(async () => {
      findButtonByLabel(container, "下一页")?.click();
    });
    expect(mockList).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, userId: undefined });

    await fillUserFilter(container, "u1");
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, userId: "u1" });
    unmount();
  });

  it("详情按钮打开抽屉展示完整字段（#126：targetId 等表格外字段入抽屉）并支持关闭", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    await act(async () => {
      findButton(container, "详情").click();
    });
    await settle(1);
    expect(document.body.textContent).toContain("详情");
    expect(document.body.textContent).toContain("r1");
    expect(document.body.textContent).toContain("创建角色");
    // Escape 关闭抽屉 → onOpenChange(false) → 抽屉字段移出文档
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    unmount();
  });

  it("详情抽屉分组展示：操作/目标/请求/载荷，metadata 用可滚动 pre，空值占位 —", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 1));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
    await settle();

    await act(async () => {
      findButton(container, "详情").click();
    });
    await settle(1);

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    for (const groupTitle of ["操作信息", "目标对象", "请求信息", "载荷与元信息"]) {
      expect(dialog?.textContent).toContain(groupTitle);
    }

    const pre = dialog?.querySelector("pre");
    expect(pre).not.toBeNull();
    expect(pre?.className).toContain("overflow-auto");
    expect(pre?.textContent).toContain('"channel": "admin-console"');

    // errorCode 缺失 → 统一占位 —（不再显示 "-"）
    const emptyValues = Array.from(dialog?.querySelectorAll("dd") ?? []).filter((dd) => dd.textContent?.trim() === "—");
    expect(emptyValues.length).toBeGreaterThanOrEqual(1);
    // 逐字段复制按钮（无障碍名称含字段标签）
    const copyLabels = Array.from(dialog?.querySelectorAll("dd button") ?? []).map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(copyLabels).toContain("复制 用户 ID");
    unmount();
  });

  it("分页条：首页上一页禁用，下一页翻页后上一页可用并可返回", async () => {
    mockList.mockResolvedValue(listData([CREATE_ITEM], 45));
    const { container, unmount } = await mount(React.createElement(OperationLogPage));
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
