/// <reference lib="dom" />

/**
 * 用户故事：
 * A04 角色管理页：
 * 作为平台管理员访问 /admin/roles 时，应看到角色目录（名称/描述/权限/状态/创建时间/操作）；
 * 预置角色只读（仅可启停，admin 角色开关禁用），自定义角色可新建 / 编辑 / 删除 / 启停；
 * 列表加载中/失败可重试/无数据三种状态均给出明确反馈；角色超过一页时可用页码翻页。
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

/** admin-roles 字典桩 */
const ROLES_DICT = {
  title: "角色列表",
  colName: "名称",
  colDescription: "描述",
  colPermissions: "权限",
  colStatus: "状态",
  colCreatedAt: "创建时间",
  colActions: "操作",
  actionEdit: "编辑",
  actionDelete: "删除",
  builtinBadge: "内置",
  builtinLockedHint: "预置角色不可编辑、不可删除，仅可启停",
  statusEnabled: "已启用",
  statusDisabled: "已禁用",
  confirmDelete: "确定删除此角色？",
  msgDeleted: "已删除",
  msgDeleteFailed: "删除失败",
  newRole: "新增角色",
  drawerEditTitle: "编辑角色",
  drawerNewTitle: "新增角色",
  save: "保存",
  msgUpdated: "已更新",
  msgCreated: "已创建",
  msgSaveFailed: "保存失败",
  formName: "名称",
  formDescription: "描述",
  formPermissions: "权限",
  permissionsPlaceholder: "如 users:read",
};

/** admin-pages 字典桩（公共层 ListPagination / LoadingState 也读它） */
const SHARED_DICT = {
  "admin-pages.loading": "加载中...",
  "admin-pages.queryFailed": "查询失败",
  "admin-pages.retry": "重试",
  "admin-pages.search": "搜索",
  "admin-pages.reset": "重置",
  "admin-pages.all": "全部",
  "admin-pages.previousPage": "上一页",
  "admin-pages.nextPage": "下一页",
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
  "admin-pages.deleting": "删除中...",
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

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-roles") return ROLES_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    if (key === "semantic") return SEMANTIC_DICT;
    return {};
  },
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mock(() => {}), push: mock(() => {}), prefetch: mock(() => {}) }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: () => "2026/07/01",
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "now",
  }),
}));

const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

/** Server Action 返回值桩（仅用于本文件断言，不影响被测模块类型） */
type ActionResult = { ok: boolean; data?: unknown; error?: { message?: string } | null };

const mockList = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true, data: [] }));
const mockCreate = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockUpdate = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockDelete = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockList,
  adminCreateRole: mockCreate,
  adminUpdateRole: mockUpdate,
  adminDeleteRole: mockDelete,
}));

const { default: RoleListPage } = await import("./page");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------

/** 预置角色（admin）：不可编辑 / 不可删除，开关禁用 */
const ADMIN_ROLE = {
  id: "r1",
  name: "admin",
  description: "系统管理员",
  permissions: ["users:read"],
  isBuiltin: true,
  enabled: true,
  createdAt: "2026-07-01T00:00:00.000Z",
};

/** 自定义角色（描述为空，走 "-" 占位） */
const CUSTOM_ROLE = {
  id: "r2",
  name: "editor",
  description: null,
  permissions: ["posts:read", "posts:write"],
  isBuiltin: false,
  enabled: true,
  createdAt: "2026-07-02T00:00:00.000Z",
};

/** 生成 n 个自定义角色（分页用例） */
function manyRoles(n: number) {
  return Array.from({ length: n }, (_, i) => ({ ...CUSTOM_ROLE, id: `r${i + 2}`, name: `role-${i + 2}` }));
}

/** 服务端分页页大小（与页面 PAGE_SIZE 一致） */
const TEST_PAGE_SIZE = 10;

/** 角色分页返回值桩（单页场景：全部行当作第 1 页） */
function roleList(roles: unknown[]): ActionResult {
  return { ok: true, data: { items: roles, total: roles.length } };
}

/** 按页码切片的角色分页桩（翻页场景，模拟服务端分页） */
function rolePages(roles: unknown[]) {
  return async (input?: unknown): Promise<ActionResult> => {
    const page = Number((input as { page?: number } | undefined)?.page ?? 1);
    const start = (page - 1) * TEST_PAGE_SIZE;
    return {
      ok: true,
      data: { items: roles.slice(start, start + TEST_PAGE_SIZE), total: roles.length },
    };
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

/** 冲刷 effect 内的异步加载与弹窗交互 */
async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn as HTMLButtonElement;
}

/** 文本精确匹配（页码按钮用，避免与行内数字内容混淆） */
function findExactButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn as HTMLButtonElement;
}

/** 公共层分页按钮以 aria-label 暴露上一页/下一页 */
function findButtonByLabel(root: ParentNode, label: string): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

/** Radix Dialog 内容经 portal 渲染在 document.body */
function dialogContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="dialog-content"]');
}

/** Radix AlertDialog 内容经 portal 渲染在 document.body */
function alertContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="alert-dialog-content"]');
}

/** 原生 setter + input 事件（React 受控输入） */
function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** 第 rowIndex 行（1 起） */
function row(container: ParentNode, index: number): HTMLElement {
  return q<HTMLElement>(container, `tbody tr:nth-child(${index})`);
}

beforeEach(() => {
  mockList.mockReset();
  mockCreate.mockReset();
  mockUpdate.mockReset();
  mockDelete.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockList.mockResolvedValue(roleList([]));
  mockCreate.mockResolvedValue({ ok: true });
  mockUpdate.mockResolvedValue({ ok: true });
  mockDelete.mockResolvedValue({ ok: true });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("RoleListPage（A04 角色管理）", () => {
  it("首次加载渲染内置与自定义角色：徽章 / 权限只读 / 启停开关 / 行内操作", async () => {
    mockList.mockResolvedValue(roleList([ADMIN_ROLE, CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    expect(mockList).toHaveBeenCalledTimes(1);
    const headers = Array.from(container.querySelectorAll("th")).map((th) => th.textContent);
    expect(headers).toEqual(["名称", "描述", "权限", "状态", "创建时间", "操作"]);

    // 预置角色：内置徽章 + 权限与操作列只读提示 + admin 开关禁用
    const adminRow = row(container, 1);
    expect(adminRow.textContent).toContain("admin");
    expect(adminRow.querySelector("[data-slot='badge']")?.textContent).toBe("内置");
    expect(adminRow.textContent).toContain("预置角色不可编辑、不可删除，仅可启停");
    expect(q<HTMLButtonElement>(adminRow, '[role="switch"]').disabled).toBe(true);
    expect(adminRow.querySelectorAll("button")).toHaveLength(1);

    // 自定义角色：权限列表 + 描述占位 + 开关可用 + 行内编辑 / 删除
    const customRow = row(container, 2);
    expect(customRow.textContent).toContain("editor");
    expect(customRow.textContent).toContain("posts:read, posts:write");
    expect(customRow.textContent).toContain("-");
    expect(q<HTMLButtonElement>(customRow, '[role="switch"]').disabled).toBe(false);
    expect(findButton(customRow, "编辑")).toBeTruthy();
    expect(findButton(customRow, "删除")).toBeTruthy();
    expect(container.textContent).toContain("2026/07/01");
    // 2 条数据 → 1 页，不渲染分页条
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("加载中展示骨架屏且不渲染表格", async () => {
    mockList.mockImplementation(() => new Promise<ActionResult>(() => {}));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle(1);

    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    unmount();
  });

  it("无角色时展示空态", async () => {
    mockList.mockResolvedValue(roleList([]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    expect(container.textContent).toContain("暂无数据");
    expect(findButtonByLabel(container, "上一页")).toBeNull();
    unmount();
  });

  it("查询失败（action 返回 ok:false）展示服务端文案与重试，重试后恢复", async () => {
    mockList
      .mockResolvedValueOnce({ ok: false, error: { message: "角色查询异常" } })
      .mockResolvedValueOnce(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    expect(container.textContent).toContain("角色查询异常");
    await act(async () => {
      findButton(container, "重试").click();
    });
    await settle();

    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("editor");
    unmount();
  });

  it("查询失败（无服务端 message）回退兜底文案", async () => {
    mockList.mockResolvedValue({ ok: false });
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    expect(container.textContent).toContain("查询失败");
    unmount();
  });

  it("查询抛异常时展示兜底错误态", async () => {
    mockList.mockRejectedValue(new Error("boom"));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    expect(container.textContent).toContain("查询失败");
    unmount();
  });

  it("新建角色：名称必填、权限文本切分、成功后关闭弹窗并刷新列表", async () => {
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(container, "新增角色"));
    await settle(1);
    expect(dialogContent().textContent).toContain("新增角色");
    // 名称为空 → 保存禁用
    expect(findButton(dialogContent(), "保存").disabled).toBe(true);

    setInput(q<HTMLInputElement>(dialogContent(), "#role-name"), "  auditor  ");
    setInput(q<HTMLInputElement>(dialogContent(), "#role-permissions"), "a:b, c:d，e:f");
    await settle(1);
    expect(findButton(dialogContent(), "保存").disabled).toBe(false);

    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const payload = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).toEqual({ name: "auditor", description: undefined, permissions: ["a:b", "c:d", "e:f"] });
    expect("enabled" in payload).toBe(false);
    expect(mockToastSuccess).toHaveBeenCalledWith("已创建");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("新建弹窗可取消：取消后关闭且不调用 action", async () => {
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(container, "新增角色"));
    await settle(1);
    clickEl(findButton(dialogContent(), "取消"));
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    unmount();
  });

  it("新建角色失败：toast 服务端文案且弹窗保持打开", async () => {
    mockCreate.mockResolvedValue({ ok: false, error: { message: "名称已存在" } });
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(container, "新增角色"));
    await settle(1);
    setInput(q<HTMLInputElement>(dialogContent(), "#role-name"), "auditor");
    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("名称已存在");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("编辑自定义角色：回填表单、可改描述与启停，保存携带 enabled", async () => {
    mockList.mockResolvedValue(roleList([ADMIN_ROLE, CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(row(container, 2), "编辑"));
    await settle(1);
    const dialog = dialogContent();
    expect(dialog.textContent).toContain("编辑角色");
    expect(q<HTMLInputElement>(dialog, "#role-name").value).toBe("editor");
    expect(q<HTMLInputElement>(dialog, "#role-permissions").value).toBe("posts:read, posts:write");

    setInput(q<HTMLInputElement>(dialog, "#role-name"), "editor2");
    setInput(q<HTMLTextAreaElement>(dialog, "#role-description"), "内容编辑");
    clickEl(q<HTMLElement>(dialog, '[role="switch"]'));
    await settle(1);
    expect(q<HTMLElement>(dialog, '[role="switch"]').getAttribute("aria-checked")).toBe("false");

    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(mockUpdate).toHaveBeenCalledWith("r2", {
      name: "editor2",
      description: "内容编辑",
      permissions: ["posts:read", "posts:write"],
      enabled: false,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("已更新");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("编辑角色失败：toast 服务端文案且弹窗保持打开", async () => {
    mockUpdate.mockResolvedValue({ ok: false, error: { message: "角色被占用" } });
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(row(container, 1), "编辑"));
    await settle(1);
    setInput(q<HTMLInputElement>(dialogContent(), "#role-name"), "editor2");
    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("角色被占用");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
    unmount();
  });

  it("删除角色：确认弹窗确认后删除、toast 并刷新列表", async () => {
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(row(container, 1), "删除"));
    await settle(1);
    expect(alertContent().textContent).toContain("确定删除此角色？");

    clickEl(q<HTMLElement>(alertContent(), '[data-slot="alert-dialog-action"]'));
    await settle();

    expect(mockDelete).toHaveBeenCalledWith("r2");
    expect(mockToastSuccess).toHaveBeenCalledWith("已删除");
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("删除角色可取消：取消后不调用 action", async () => {
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(row(container, 1), "删除"));
    await settle(1);
    clickEl(q<HTMLElement>(alertContent(), '[data-slot="alert-dialog-cancel"]'));
    await settle();

    expect(mockDelete).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    unmount();
  });

  it("删除角色失败：toast 服务端文案且确认弹窗保持打开", async () => {
    mockDelete.mockResolvedValue({ ok: false, error: { message: "预置角色不可删除" } });
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(findButton(row(container, 1), "删除"));
    await settle(1);
    clickEl(q<HTMLElement>(alertContent(), '[data-slot="alert-dialog-action"]'));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("预置角色不可删除");
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).not.toBeNull();
    unmount();
  });

  it("列表内禁用角色：调用 action 并 toast 禁用文案后刷新", async () => {
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(q<HTMLElement>(row(container, 1), '[role="switch"]'));
    await settle();

    expect(mockUpdate).toHaveBeenCalledWith("r2", { enabled: false });
    expect(mockToastSuccess).toHaveBeenCalledWith("已禁用");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("列表内启用角色：调用 action 并 toast 启用文案", async () => {
    mockList.mockResolvedValue(roleList([{ ...CUSTOM_ROLE, enabled: false }]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(q<HTMLElement>(row(container, 1), '[role="switch"]'));
    await settle();

    expect(mockUpdate).toHaveBeenCalledWith("r2", { enabled: true });
    expect(mockToastSuccess).toHaveBeenCalledWith("已启用");
    unmount();
  });

  it("列表内启停失败：toast 兜底文案且不刷新列表", async () => {
    mockUpdate.mockResolvedValue({ ok: false });
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(q<HTMLElement>(row(container, 1), '[role="switch"]'));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("保存失败");
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("列表内启停抛异常：toast 兜底文案（不卡死）", async () => {
    mockUpdate.mockRejectedValue(new Error("boom"));
    mockList.mockResolvedValue(roleList([CUSTOM_ROLE]));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    clickEl(q<HTMLElement>(row(container, 1), '[role="switch"]'));
    await settle();

    expect(mockToastError).toHaveBeenCalledWith("保存失败");
    unmount();
  });

  it("分页：超过一页时按页码翻页并展示对应页数据", async () => {
    mockList.mockImplementation(rolePages(manyRoles(11)));
    const { container, unmount } = await mount(React.createElement(RoleListPage));
    await settle();

    // 第 1 页：10 条 + 页码 1 / 2
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
    expect(container.textContent).toContain("role-2");
    expect(container.textContent).not.toContain("role-12");
    expect(findExactButton(container, "1").getAttribute("data-variant")).toBe("default");
    expect(findExactButton(container, "2").getAttribute("data-variant")).toBe("outline");

    // 下一页 → 第 2 页仅剩 1 条
    await act(async () => {
      findButtonByLabel(container, "下一页")?.click();
    });
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.textContent).toContain("role-12");
    expect(findExactButton(container, "2").getAttribute("data-variant")).toBe("default");
    expect(findButtonByLabel(container, "下一页")?.disabled).toBe(true);

    // 页码 1 → 回到第 1 页
    await act(async () => {
      findExactButton(container, "1").click();
    });
    expect(container.querySelectorAll("tbody tr")).toHaveLength(10);
    expect(findButtonByLabel(container, "上一页")?.disabled).toBe(true);
    unmount();
  });
});
