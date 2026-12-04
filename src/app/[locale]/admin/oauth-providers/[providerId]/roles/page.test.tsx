/// <reference lib="dom" />

/**
 * 用户故事（issue #17 覆盖率补强）：OAuth 角色规则页（admin-oauth-role-rules，契约 v2.2 §4.1 / C2-01~05）。
 *
 * 作为平台管理员，我在某个认证源的「角色规则」页需要：
 * - 打开页面即看到该源已配置的规则（外部角色 / 准入徽章 / 映射本地角色 / 更新时间）；
 *   加载中显示加载态，无规则显示空态，`supports_roles=false` 的源显示引导空态；
 *   查询失败展示服务端文案（无文案回退「查询失败」）而不是伪装成空数据；
 * - 「同步角色」只聚合已登录用户的第三方角色清单（红线 7：不自动写规则），
 *   命中未配置角色时额外提示；失败 / 无文案 / 传输异常均有错误反馈；
 * - 新建 / 编辑规则：外部角色必填（编辑时不可改），准入策略与映射本地角色取自角色目录；
 *   保存成功区分「已创建 / 已更新」，失败保留对话框并回退字典文案；
 * - 删除规则需 AlertDialog 二次确认，确认后调用 adminDeleteOAuthRoleRule，成功 / 失败均有反馈；
 * - providerId 缺失或未知时由服务端返回 NOT_FOUND，页面转成错误提示而非空白页。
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

import { createRoot } from "react-dom/client";

// happy-dom 缺失的浏览器 API 兜底（Radix Dialog / Select 依赖 ResizeObserver 与 matchMedia）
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
// 字典桩：双形态节点（可渲染的 String 对象 + `.value`），与生产 IntlayerNode 一致。
// 必须为模块级常量：load() 依赖 queryFailed 引用稳定性，逐次新建会导致 effect 死循环。
// ---------------------------------------------------------------------------
const n = (v: string) => Object.assign(new String(v), { value: v });

const RULES_DICT = {
  title: n("OAuth 角色规则"),
  subtitle: n("认证源：{providerId}"),
  newRule: n("新增规则"),
  syncRoles: n("同步角色"),
  syncDiscovered: n("已发现的外部角色："),
  syncEmpty: n("暂无"),
  syncHint: n("同步仅展示清单，不会自动写入规则"),
  syncUnconfiguredHint: n("存在未配置规则的角色"),
  msgSyncFailed: n("同步失败"),
  emptyHint: n("尚未配置角色规则"),
  notSupportedHint: n("该认证源未声明支持角色"),
  colExternalRole: n("外部角色"),
  colAccess: n("准入"),
  colMappedRole: n("映射本地角色"),
  colUpdatedAt: n("更新时间"),
  colActions: n("操作"),
  accessAllowed: n("允许登录"),
  accessDenied: n("拒绝登录"),
  actionEdit: n("编辑"),
  actionDelete: n("删除"),
  drawerNewTitle: n("新增角色规则"),
  drawerEditTitle: n("编辑角色规则"),
  formExternalRole: n("外部角色名"),
  formExternalRoleRequired: n("请输入外部角色名"),
  formAccess: n("准入策略"),
  formMappedRole: n("映射本地角色"),
  save: n("保存"),
  msgCreated: n("规则已创建"),
  msgUpdated: n("规则已更新"),
  msgDeleted: n("规则已删除"),
  msgSaveFailed: n("保存失败"),
  msgDeleteFailed: n("删除失败"),
  confirmDelete: n("确认删除该角色规则？"),
};

const SHARED_DICT = {
  "admin-pages.loading": n("加载中..."),
  "admin-pages.queryFailed": n("查询失败"),
  "admin-pages.cancel": n("取消"),
  "admin-pages.saving": n("保存中..."),
  "admin-pages.deleting": n("删除中..."),
};

const SEMANTIC_DICT = {
  "semantic.emptyTitle": n("暂无数据"),
  "semantic.emptyDescription": n("暂无可用数据，请稍后重试"),
  "semantic.noResultTitle": n("未找到匹配结果"),
  "semantic.noResultDescription": n("请尝试调整筛选条件"),
  "semantic.forbiddenTitle": n("暂无权限"),
  "semantic.forbiddenDescription": n("请联系管理员开通权限"),
  "semantic.errorTitle": n("加载失败"),
  "semantic.errorDescription": n("网络异常，请稍后重试"),
  "semantic.loading": n("加载中..."),
  "semantic.retry": n("重试"),
};

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-oauth-role-rules") return RULES_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    if (key === "semantic") return SEMANTIC_DICT;
    return {};
  },
}));

/** 可变路由参数：覆盖 providerId 正常 / 未知 / 缺失三种入口 */
let currentParams: { providerId?: string } = { providerId: "casdoor" };
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mock(() => {}), replace: mock(() => {}) }),
  useSearchParams: () => new URLSearchParams(""),
  useParams: () => currentParams,
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (value: number) => String(value),
    formatRelativeTime: () => "recent",
  }),
}));

const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});
const mockToastInfo = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError, info: mockToastInfo },
}));

// ---------------------------------------------------------------------------
// Server Actions 整模块桩（避免真实数据库连接 / 鉴权）
// ---------------------------------------------------------------------------
type ActionResult = { ok: boolean; data?: unknown; error?: { code?: string; message?: string } };

const mockListRules = mock(async (_providerId?: string): Promise<ActionResult> => ({
  ok: true,
  data: [],
}));
const mockUpsertRule = mock(async (_input?: unknown): Promise<ActionResult> => ({ ok: true }));
const mockDeleteRule = mock(async (_id?: string): Promise<ActionResult> => ({ ok: true }));
const mockSyncRoles = mock(async (_providerId?: string): Promise<ActionResult> => ({
  ok: true,
  data: { discoveredRoles: [], unconfiguredRoles: [] },
}));
const mockGetProvider = mock(async (_providerId?: string): Promise<ActionResult> => ({
  ok: true,
  data: { supportsRoles: true },
}));
const mockListRoles = mock(async (): Promise<ActionResult> => ({ ok: true, data: [] }));

mock.module("@/actions/oauth-role-rules", () => ({
  adminListOAuthRoleRules: mockListRules,
  adminUpsertOAuthRoleRule: mockUpsertRule,
  adminDeleteOAuthRoleRule: mockDeleteRule,
  adminSyncOAuthRoles: mockSyncRoles,
}));
mock.module("@/actions/oauth-providers", () => ({
  adminGetOAuthProviderByProviderId: mockGetProvider,
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));

// 静态 import 无法工作：mock.module 必须在被测模块加载前注册，故走动态 import
const { default: OAuthRoleRulesPage } = await import("./page");

// ---------------------------------------------------------------------------
// 数据桩
// ---------------------------------------------------------------------------
const ROLE_OPTIONS = [{ name: "normal-user" }, { name: "paid-user" }];
const RULE_ALLOWED = {
  id: "r1",
  providerId: "casdoor",
  externalRole: "role-app-normal-user",
  access: "allowed" as const,
  mappedRole: "normal-user",
  note: null,
  createdAt: "2026-07-01T02:00:00.000Z",
};
const RULE_DENIED = {
  id: "r2",
  providerId: "casdoor",
  externalRole: "role-app-guest",
  access: "denied" as const,
  mappedRole: "paid-user",
  note: null,
  createdAt: "2026-07-02T03:00:00.000Z",
};

// ---------------------------------------------------------------------------
// 渲染 / 交互辅助
// ---------------------------------------------------------------------------
function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OAuthRoleRulesPage));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 冲刷 effect 内的异步数据加载（load 为 async，含两个动态 import） */
async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

function dialogContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="dialog-content"]');
}

function alertDialogContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="alert-dialog-content"]');
}

function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn;
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function rows(container: ParentNode): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>("tbody tr"));
}

/** 同步结果卡片（与规则表格 Card 区分：以「已发现的外部角色：」标签定位） */
function syncCard(container: ParentNode): HTMLElement {
  const card = Array.from(container.querySelectorAll<HTMLElement>('[data-slot="card"]')).find((c) =>
    c.textContent?.includes("已发现的外部角色："),
  );
  if (!card) throw new Error("未找到同步结果卡片");
  return card;
}

function comboboxes(): HTMLElement[] {
  return Array.from(dialogContent().querySelectorAll<HTMLElement>('[role="combobox"]'));
}

/** 选择对话框内的第 index 个 Radix Select 的选项（0=准入策略，1=映射本地角色） */
async function pickSelectOption(index: number, optionText: string) {
  clickEl(comboboxes()[index]);
  await settle(1);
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

/** deferred 桩：用于断言 saving / deleting 中间态 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** 最近一次 toast 文案（字典节点为 String 对象，取原始字符串比较） */
function lastToast(t: { mock: { calls: unknown[][] } }): string {
  return String(t.mock.calls.at(-1)?.[0]);
}

beforeEach(() => {
  currentParams = { providerId: "casdoor" };
  mockListRules.mockReset();
  mockUpsertRule.mockReset();
  mockDeleteRule.mockReset();
  mockSyncRoles.mockReset();
  mockGetProvider.mockReset();
  mockListRoles.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockToastInfo.mockReset();

  mockListRules.mockResolvedValue({ ok: true, data: [] });
  mockUpsertRule.mockResolvedValue({ ok: true, data: { id: "r-new" } });
  mockDeleteRule.mockResolvedValue({ ok: true });
  mockSyncRoles.mockResolvedValue({
    ok: true,
    data: { discoveredRoles: [], unconfiguredRoles: [] },
  });
  mockGetProvider.mockResolvedValue({ ok: true, data: { supportsRoles: true } });
  mockListRoles.mockResolvedValue({ ok: true, data: ROLE_OPTIONS });
});

afterEach(() => {
  document.body.innerHTML = "";
});

// ---------------------------------------------------------------------------
// 列表：加载 / 空态 / 不支持 / 错误
// ---------------------------------------------------------------------------
describe("OAuthRoleRulesPage 规则列表（加载 / 空态 / 不支持 / 错误）", () => {
  it("首帧显示加载态，加载完成后渲染规则的外部角色、准入徽章、映射角色与更新时间", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED, RULE_DENIED] });
    const { container, unmount } = mount();

    // 首帧：loading 态，尚未渲染表格
    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("table")).toBeNull();

    await settle();

    expect(mockListRules).toHaveBeenCalledWith("casdoor");
    expect(mockGetProvider).toHaveBeenCalledWith("casdoor");
    const body = rows(container);
    expect(body.length).toBe(2);
    expect(body[0]?.textContent).toContain("role-app-normal-user");
    expect(body[0]?.textContent).toContain("允许登录");
    expect(body[0]?.textContent).toContain("normal-user");
    expect(body[0]?.textContent).toContain("2026-07-01T02:00:00.000Z");
    expect(body[1]?.textContent).toContain("role-app-guest");
    expect(body[1]?.textContent).toContain("拒绝登录");
    expect(body[1]?.textContent).toContain("2026-07-02T03:00:00.000Z");
    unmount();
  });

  it("无规则时展示空态引导，且不再渲染表格", async () => {
    const { container, unmount } = mount();
    await settle();

    expect(container.textContent).toContain("尚未配置角色规则");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("认证源未声明支持角色时展示引导空态（即使存在规则数据）", async () => {
    mockGetProvider.mockResolvedValue({ ok: true, data: { supportsRoles: false } });
    const { container, unmount } = mount();
    await settle();

    expect(container.textContent).toContain("该认证源未声明支持角色");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("规则查询失败时提示服务端文案，且不把失败伪装成空数据", async () => {
    mockListRules.mockResolvedValue({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "服务暂时不可用" },
    });
    const { container, unmount } = mount();
    await settle();

    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(lastToast(mockToastError)).toBe("服务暂时不可用");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("权限不足时渲染禁止访问空态且不 toast", async () => {
    mockListRules.mockResolvedValue({
      ok: false,
      error: { code: "FORBIDDEN", message: "无权限查看角色规则" },
    });
    const { container, unmount } = mount();
    await settle();

    expect(mockToastError).not.toHaveBeenCalled();
    expect(container.textContent).toContain("暂无权限");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("规则查询失败且无服务端文案时回退「查询失败」", async () => {
    mockListRules.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR" } });
    const { unmount } = mount();
    await settle();

    expect(lastToast(mockToastError)).toBe("查询失败");
    unmount();
  });

  it("Server Action 传输异常时提示「查询失败」而不是永久 spinner", async () => {
    mockListRules.mockRejectedValue(new Error("network down"));
    const { container, unmount } = mount();
    await settle();

    expect(lastToast(mockToastError)).toBe("查询失败");
    expect(container.textContent).not.toContain("加载中...");
    unmount();
  });

  it("提供方查询失败或缺数据时保持不支持态未知，规则列表照常渲染", async () => {
    mockGetProvider.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR" } });
    mockListRoles.mockResolvedValue({ ok: true });
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED] });
    const { container, unmount } = mount();
    await settle();

    expect(rows(container).length).toBe(1);
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("角色目录未加载到数据时，映射本地角色下拉无可选项", async () => {
    mockListRoles.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR" } });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    clickEl(comboboxes()[1]);
    await settle(1);
    expect(document.body.querySelectorAll('[role="option"]').length).toBe(0);
    unmount();
  });

  it("角色目录有数据时，映射本地角色下拉列出目录中的角色", async () => {
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    clickEl(comboboxes()[1]);
    await settle(1);
    const options = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]'));
    expect(options.map((o) => o.textContent)).toEqual(["normal-user", "paid-user"]);
    unmount();
  });
});

// ---------------------------------------------------------------------------
// providerId 缺失 / 未知
// ---------------------------------------------------------------------------
describe("OAuthRoleRulesPage providerId 入口", () => {
  it("未知 providerId：以该 id 查询并把服务端 NOT_FOUND 转成错误提示", async () => {
    currentParams = { providerId: "ghost" };
    mockListRules.mockResolvedValue({
      ok: false,
      error: { code: "NOT_FOUND", message: "OAuth 提供方不存在" },
    });
    const { container, unmount } = mount();

    expect(container.textContent).toContain("认证源：ghost");
    await settle();

    expect(mockListRules).toHaveBeenCalledWith("ghost");
    expect(lastToast(mockToastError)).toBe("OAuth 提供方不存在");
    unmount();
  });

  it("providerId 缺失：仍以 undefined 发起查询并以空态兜底", async () => {
    currentParams = {};
    const { container, unmount } = mount();
    await settle();

    expect(mockListRules).toHaveBeenCalledWith(undefined);
    expect(container.textContent).toContain("尚未配置角色规则");
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 同步第三方角色
// ---------------------------------------------------------------------------
describe("OAuthRoleRulesPage 同步角色（只聚合清单，不写规则）", () => {
  it("同步成功时展示已发现角色清单，并对未配置角色额外提示", async () => {
    mockSyncRoles.mockResolvedValue({
      ok: true,
      data: { discoveredRoles: ["role-app-a", "role-app-b"], unconfiguredRoles: ["role-app-b"] },
    });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "同步角色"));
    await settle();

    expect(mockSyncRoles).toHaveBeenCalledWith("casdoor");
    const card = syncCard(container);
    expect(card.textContent).toContain("已发现的外部角色：");
    expect(card.textContent).toContain("role-app-a");
    expect(card.textContent).toContain("role-app-b");
    expect(card.textContent).toContain("同步仅展示清单，不会自动写入规则");
    // 未配置规则的角色需高亮（destructive），已配置的为普通描边徽章
    const badges = Array.from(card.querySelectorAll<HTMLElement>('[data-slot="badge"]'));
    expect(badges.map((b) => b.textContent)).toEqual(["role-app-a", "role-app-b"]);
    expect(badges[0]?.dataset.variant).toBe("outline");
    expect(badges[1]?.dataset.variant).toBe("destructive");
    expect(mockToastInfo).toHaveBeenCalledTimes(1);
    expect(lastToast(mockToastInfo)).toBe("存在未配置规则的角色");
    unmount();
  });

  it("同步成功但未发现任何角色时展示「暂无」，且不打扰用户", async () => {
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "同步角色"));
    await settle();

    const card = syncCard(container);
    expect(card.textContent).toContain("暂无");
    expect(card.textContent).not.toContain("role-app-a");
    expect(card.querySelectorAll('[data-slot="badge"]').length).toBe(0);
    expect(mockToastInfo).not.toHaveBeenCalled();
    unmount();
  });

  it("同步失败时提示服务端文案", async () => {
    mockSyncRoles.mockResolvedValue({
      ok: false,
      error: { code: "FORBIDDEN", message: "无同步权限" },
    });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "同步角色"));
    await settle();

    expect(lastToast(mockToastError)).toBe("无同步权限");
    unmount();
  });

  it("同步失败无文案、以及传输异常时均回退「同步失败」", async () => {
    mockSyncRoles.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR" } });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "同步角色"));
    await settle();
    expect(lastToast(mockToastError)).toBe("同步失败");

    mockSyncRoles.mockRejectedValue(new Error("network down"));
    clickEl(findButton(container, "同步角色"));
    await settle();
    expect(lastToast(mockToastError)).toBe("同步失败");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 新建 / 编辑规则
// ---------------------------------------------------------------------------
describe("OAuthRoleRulesPage 新建 / 编辑规则", () => {
  it("「新增规则」打开空白表单：默认准入为允许登录、映射为 normal-user", async () => {
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);

    expect(dialogContent().textContent).toContain("新增角色规则");
    const input = document.body.querySelector<HTMLInputElement>("#rule-external");
    expect(input?.value).toBe("");
    expect(input?.disabled).toBe(false);
    expect(dialogContent().textContent).toContain("允许登录");
    expect(dialogContent().textContent).toContain("normal-user");
    unmount();
  });

  it("「取消」关闭新增对话框，不触发保存", async () => {
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    clickEl(findButton(dialogContent(), "取消"));
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockUpsertRule).not.toHaveBeenCalled();
    unmount();
  });

  it("「编辑」打开带原值的表单：标题为编辑、外部角色回填且不可修改", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED] });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[0] as HTMLElement, "编辑"));
    await settle(1);

    expect(dialogContent().textContent).toContain("编辑角色规则");
    const input = document.body.querySelector<HTMLInputElement>("#rule-external");
    expect(input?.value).toBe("role-app-normal-user");
    expect(input?.disabled).toBe(true);
    expect(dialogContent().textContent).toContain("normal-user");
    unmount();
  });

  it("外部角色为空或仅空白时拒绝保存并提示必填", async () => {
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    clickEl(findButton(dialogContent(), "保存"));
    await settle(1);
    expect(lastToast(mockToastError)).toBe("请输入外部角色名");

    setInputValue(q<HTMLInputElement>(document.body, "#rule-external"), "   ");
    clickEl(findButton(dialogContent(), "保存"));
    await settle(1);
    expect(lastToast(mockToastError)).toBe("请输入外部角色名");
    expect(mockUpsertRule).not.toHaveBeenCalled();
    unmount();
  });

  it("新建保存：外部角色去空格后提交，成功后提示已创建、关闭对话框并回列表", async () => {
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    setInputValue(q<HTMLInputElement>(document.body, "#rule-external"), "  role-app-x  ");
    await pickSelectOption(0, "拒绝登录");
    await pickSelectOption(1, "paid-user");
    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(mockUpsertRule).toHaveBeenCalledWith({
      providerId: "casdoor",
      externalRole: "role-app-x",
      access: "denied",
      mappedRole: "paid-user",
    });
    expect(lastToast(mockToastSuccess)).toBe("规则已创建");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockListRules).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("编辑保存：以原外部角色与新的映射角色提交，成功提示已更新", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED] });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[0] as HTMLElement, "编辑"));
    await settle(1);
    await pickSelectOption(1, "paid-user");
    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(mockUpsertRule).toHaveBeenCalledWith({
      providerId: "casdoor",
      externalRole: "role-app-normal-user",
      access: "allowed",
      mappedRole: "paid-user",
    });
    expect(lastToast(mockToastSuccess)).toBe("规则已更新");
    unmount();
  });

  it("保存进行中：按钮显示「保存中...」并禁用，完成后回到列表", async () => {
    const pending = deferred<ActionResult>();
    mockUpsertRule.mockImplementation(() => pending.promise);
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    setInputValue(q<HTMLInputElement>(document.body, "#rule-external"), "role-app-x");
    clickEl(findButton(dialogContent(), "保存"));
    await settle(1);

    const savingButton = findButton(dialogContent(), "保存中...");
    expect(savingButton.disabled).toBe(true);

    await act(async () => {
      pending.resolve({ ok: true, data: { id: "r-new" } });
    });
    await settle();
    expect(lastToast(mockToastSuccess)).toBe("规则已创建");
    unmount();
  });

  it("保存失败时保留对话框并提示服务端文案", async () => {
    mockUpsertRule.mockResolvedValue({
      ok: false,
      error: { code: "CONFLICT", message: "规则已存在" },
    });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    setInputValue(q<HTMLInputElement>(document.body, "#rule-external"), "role-app-x");
    clickEl(findButton(dialogContent(), "保存"));
    await settle();

    expect(lastToast(mockToastError)).toBe("规则已存在");
    expect(dialogContent().textContent).toContain("新增角色规则");
    expect(mockListRules).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("保存失败无文案、以及传输异常时均回退「保存失败」", async () => {
    mockUpsertRule.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR" } });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(container, "新增规则"));
    await settle(1);
    setInputValue(q<HTMLInputElement>(document.body, "#rule-external"), "role-app-x");
    clickEl(findButton(dialogContent(), "保存"));
    await settle();
    expect(lastToast(mockToastError)).toBe("保存失败");

    mockUpsertRule.mockRejectedValue(new Error("network down"));
    clickEl(findButton(dialogContent(), "保存"));
    await settle();
    expect(lastToast(mockToastError)).toBe("保存失败");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 删除规则（AlertDialog 二次确认）
// ---------------------------------------------------------------------------
describe("OAuthRoleRulesPage 删除规则", () => {
  it("点击「删除」先弹二次确认，取消后不调用删除接口", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED, RULE_DENIED] });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[1] as HTMLElement, "删除"));
    await settle(1);

    expect(alertDialogContent().textContent).toContain("确认删除该角色规则？");
    expect(alertDialogContent().textContent).toContain("role-app-guest");
    expect(mockDeleteRule).not.toHaveBeenCalled();

    clickEl(findButton(alertDialogContent(), "取消"));
    await settle(1);
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockDeleteRule).not.toHaveBeenCalled();
    unmount();
  });

  it("确认删除：以该行 id 调用删除接口，成功提示已删除并回列表", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED, RULE_DENIED] });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[1] as HTMLElement, "删除"));
    await settle(1);
    clickEl(findButton(alertDialogContent(), "删除"));
    await settle();

    expect(mockDeleteRule).toHaveBeenCalledWith("r2");
    expect(lastToast(mockToastSuccess)).toBe("规则已删除");
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockListRules).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("删除进行中：确认按钮显示「删除中...」并禁用，完成后提示已删除", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_ALLOWED, RULE_DENIED] });
    const pending = deferred<ActionResult>();
    mockDeleteRule.mockImplementation(() => pending.promise);
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[1] as HTMLElement, "删除"));
    await settle(1);
    clickEl(findButton(alertDialogContent(), "删除"));
    await settle(1);

    const deletingButton = findButton(alertDialogContent(), "删除中...");
    expect(deletingButton.disabled).toBe(true);
    expect(findButton(alertDialogContent(), "取消").disabled).toBe(true);

    await act(async () => {
      pending.resolve({ ok: true });
    });
    await settle();
    expect(lastToast(mockToastSuccess)).toBe("规则已删除");
    unmount();
  });

  it("删除失败时保留确认框并提示服务端文案", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_DENIED] });
    mockDeleteRule.mockResolvedValue({
      ok: false,
      error: { code: "NOT_FOUND", message: "规则不存在" },
    });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[0] as HTMLElement, "删除"));
    await settle(1);
    clickEl(findButton(alertDialogContent(), "删除"));
    await settle();

    expect(lastToast(mockToastError)).toBe("规则不存在");
    expect(alertDialogContent().textContent).toContain("role-app-guest");
    expect(mockListRules).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("删除失败无文案、以及传输异常时均回退「删除失败」", async () => {
    mockListRules.mockResolvedValue({ ok: true, data: [RULE_DENIED] });
    mockDeleteRule.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR" } });
    const { container, unmount } = mount();
    await settle();

    clickEl(findButton(rows(container)[0] as HTMLElement, "删除"));
    await settle(1);
    clickEl(findButton(alertDialogContent(), "删除"));
    await settle();
    expect(lastToast(mockToastError)).toBe("删除失败");

    mockDeleteRule.mockRejectedValue(new Error("network down"));
    clickEl(findButton(alertDialogContent(), "删除"));
    await settle();
    expect(lastToast(mockToastError)).toBe("删除失败");
    unmount();
  });
});
