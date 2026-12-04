/// <reference lib="dom" />
import { describe, it, expect, mock, afterEach, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* ok */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { ADMIN_DEFAULT_BAN_REASON } from "@/lib/auth/admin-constants";

// ---------------------------------------------------------------------------
// 模块桩：mock.module 必须先于被测模块加载
// ---------------------------------------------------------------------------
afterEach(() => {
  document.body.innerHTML = "";
});

const mockPush = mock((..._args: unknown[]) => {});
const mockReplace = mock((..._args: unknown[]) => {});
const mockRefresh = mock((..._args: unknown[]) => {});
let mockSearchParams = new URLSearchParams("");
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, refresh: mockRefresh }),
  useSearchParams: () => mockSearchParams,
}));

const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});
const mockToastInfo = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError, info: mockToastInfo },
}));

const mockGetLocalizedUrl = mock((path: string, locale: string) => `/${locale}${path}`);
mock.module("intlayer", () => ({ getLocalizedUrl: mockGetLocalizedUrl }));

/** admin-users 字典桩（覆盖本页与弹窗读取的全部 key） */
const USERS_DICT = {
  title: "用户列表",
  colName: "用户名",
  colKind: "类型",
  kindStaff: "员工",
  kindApp: "APP",
  kindBoth: "员工+APP",
  filterAllKind: "全部类型",
  colDevices: "设备",
  colPolicy: "防护配置",
  policyActive: "启用",
  policyArchived: "已归档",
  policyNone: "无",
  colConsent: "统计同意",
  consentSummary: "授权 {granted} · 撤回 {revoked} · 未表态 {unset}",
  colEmail: "邮箱",
  colPhone: "手机号",
  phoneVerified: "已验证",
  phoneUnverified: "未验证",
  filterPhoneBound: "手机绑定",
  filterAllPhoneBound: "全部绑定状态",
  optionPhoneBound: "已绑定",
  optionPhoneUnbound: "未绑定",
  filterPhoneVerified: "手机验证",
  filterAllPhoneVerified: "全部验证状态",
  exportCsv: "导出当前页",
  exportCsvDone: "已导出 {count} 条用户数据",
  exportEmpty: "当前页无数据可导出",
  colRole: "角色",
  colStatus: "状态",
  colLoginMethod: "登录方式",
  colLastLogin: "最近登录方式",
  colCreatedAt: "创建时间",
  colActions: "操作",
  statusBanned: "已禁用",
  statusActive: "正常",
  actionDetail: "详情",
  actionEditRole: "编辑角色",
  actionResetPassword: "重置密码",
  actionEnable: "启用",
  actionDisable: "禁用",
  confirmEnable: "确定启用该用户？",
  msgEnabled: "已启用",
  msgDisabled: "已禁用",
  msgOpFailed: "操作失败",
  resetPasswordTitle: "重置密码：{name}",
  resetPasswordConfirm: "是否确认对该用户进行密码重置？",
  resetPasswordConfirmDesc: "重置后将生成一次性新密码（仅展示一次），用户原密码立即失效。",
  generatingPassword: "正在生成新密码…",
  generatedPasswordLabel: "一次性密码（仅展示一次，请立即复制）",
  copyPassword: "复制密码",
  copied: "已复制",
  copyFailed: "复制失败",
  msgPasswordReset: "密码已重置",
  msgResetFailed: "重置失败",
  drawerEditRole: "编辑用户角色",
  msgRoleUpdated: "角色已更新",
  msgUpdateFailed: "更新失败",
  save: "保存",
  optionAdmin: "管理员 (admin)",
  optionNormalUser: "普通用户 (normal-user)",
  optionPaidUser: "付费用户 (paid-user)",
  optionDisabled: "（已禁用）",
  filterAllLoginMethods: "全部登录方式",
  optionLoginEmail: "邮箱密码",
  filterAllStatus: "全部状态",
  optionStatusActive: "正常",
  optionStatusPending: "待邮箱验证",
  optionStatusBanned: "已禁用",
  // A-49/A-37
  actionCreateUser: "新建用户",
  createUserTitle: "新建用户",
  createUserDesc: "一次性密码由服务端生成，用户首次登录后必须改密。",
  createPasswordLabel: "一次性密码（仅展示一次）",
  createNotifySent: "一次性密码已发送至目标邮箱。",
  createNotifyNotSent: "邮件通知未发送，请线下交付一次性密码。",
  msgUserCreated: "用户已创建",
  msgCreateFailed: "创建失败",
  creating: "创建中…",
  badgeMustChangePassword: "待改密",
  // A02：姓名编辑 / 删除 / 伪装登录 / 多选批量
  actionEdit: "编辑",
  drawerEditUser: "编辑用户",
  msgUserUpdated: "用户已更新",
  nameRequired: "请输入姓名",
  actionDeleteUser: "删除用户",
  confirmDeleteDesc: "将软删除该用户并匿名化其个人信息，该操作不可恢复。",
  msgUserDeleted: "用户已删除",
  actionImpersonate: "以该用户身份进入",
  impersonateDesc: "将以该用户身份登录控制台，本次操作会记入审计。确认继续？",
  impersonateEntering: "正在进入…",
  msgImpersonateFailed: "身份切换失败",
  colSelect: "选择",
  selectAll: "全选当前页",
  selectedCount: "已选 {count} 项",
  batchClear: "清空选择",
  batchStatus: "批量改状态",
  batchRole: "批量改角色",
  batchDelete: "批量删除",
  batchDeleteDesc: "将软删除选中的 {count} 个用户并匿名化个人信息，该操作不可恢复。",
  batchStatusLabel: "目标状态",
  batchRoleLabel: "目标角色",
  batchStatusEnable: "启用",
  batchStatusDisable: "禁用",
  batchLimitExceeded: "单批最多 50 个用户，请减少选择",
  msgBatchDone: "批量操作完成，影响 {count} 条",
  batchConfirm: "执行",
  pageSelectionCleared: "翻页已清空所选用户",
};

/** admin-user-detail 字典桩（列表页复用详情页 BanUserDialog 读取的封禁文案） */
const DETAIL_DICT = {
  banAction: "禁用账号",
  banConfirmDesc: "将禁用该账号并立即销毁其全部会话与 API Key，确认继续？",
  banReasonLabel: "封禁原因",
  banReasonPlaceholder: "填写封禁原因（≤256 字）",
  banDurationLabel: "封禁时长",
  banDurationPermanent: "永久封禁",
  banDurationDays: "{days} 天",
  cancel: "取消",
  confirm: "确认",
};

/** admin-pages 字典桩（公共层 ListToolbar / ListPagination / ConfirmDialog 也读它） */
const SHARED_DICT = {
  "admin-pages.loading": "加载中...",
  "admin-pages.queryFailed": "查询失败",
  "admin-pages.retry": "重试",
  "admin-pages.search": "搜索",
  "admin-pages.all": "全部",
  "admin-pages.allRoles": "全部角色",
  "admin-pages.previousPage": "上一页",
  "admin-pages.nextPage": "下一页",
  "admin-pages.cancel": "取消",
  "admin-pages.saving": "保存中...",
  "admin-pages.reset": "重置",
  "admin-pages.resetting": "重置中...",
  "admin-pages.deleting": "删除中...",
};

/** semantic 字典桩（LoadingState / EmptyState 读取） */
const SEMANTIC_DICT = {
  "semantic.emptyTitle": "暂无数据",
  "semantic.emptyDescription": "暂无可用数据，请稍后重试",
  "semantic.noResultTitle": "未找到匹配结果",
  "semantic.noResultDescription": "请尝试调整筛选条件",
  "semantic.errorTitle": "加载失败",
  "semantic.errorDescription": "网络异常，请稍后重试",
  "semantic.loading": "加载中...",
  "semantic.retry": "重试",
};

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-users") return USERS_DICT;
    if (key === "admin-user-detail") return DETAIL_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    if (key === "semantic") return SEMANTIC_DICT;
    return {};
  },
}));

// Mock Server Actions（避免触发真实数据库连接）
/** Server Action 返回值桩（仅用于本文件断言，不影响被测模块类型） */
type ActionResult = { ok: boolean; data?: unknown; error?: { message: string } | null };

const mockListUsers = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [], total: 0 },
}));
const mockListRoles = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: [],
}));
const mockUpdateRole = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockToggleStatus = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
/** 一次性密码夹具（重置密码流程返回值；非真实凭据，仅测试用） */
const ONE_TIME_PASSWORD_FIXTURE = ["OneTime", "Pass123"].join("");

const mockResetPassword = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { password: ONE_TIME_PASSWORD_FIXTURE },
}));

/** A-49 代建号返回值（一次性密码 + 用户投影；非真实凭据） */
const mockCreateUser = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { password: ONE_TIME_PASSWORD_FIXTURE, user: { id: "created-1" } },
}));

/** A02：新增写动作（姓名 / 删除 / 批量） */
const mockUpdateName = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockDeleteUser = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockBatchStatus = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockBatchRole = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockBatchDelete = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
/** A02：impersonation 共享入口（复用 admin-impersonation 单一实现，不复制逻辑） */
const mockImpersonate = mock(async (..._args: unknown[]): Promise<{ ok: boolean; message?: string }> => ({ ok: true }));

mock.module("@/actions/users", () => ({
  adminListUsers: mockListUsers,
  adminGetUser: mock(async () => ({ ok: true, data: null })),
  adminUpdateUserRole: mockUpdateRole,
  adminUpdateUserName: mockUpdateName,
  adminToggleUserStatus: mockToggleStatus,
  adminResetPassword: mockResetPassword,
  adminCreateUser: mockCreateUser,
  adminDeleteUser: mockDeleteUser,
  adminBatchSetStatus: mockBatchStatus,
  adminBatchRole: mockBatchRole,
  adminBatchDelete: mockBatchDelete,
}));

mock.module("@/lib/auth/admin-impersonation", () => ({
  impersonateUserAsAdmin: mockImpersonate,
}));

mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));

// A-72：登录方式筛选项来自 provider 表（页面加载时并行请求）
mock.module("@/actions/oauth-providers", () => ({
  adminListOAuthProviders: mock(async () => ({
    ok: true,
    data: [{ providerId: "casdoor", name: "Casdoor" }],
  })),
}));

// useAppFormatter 桩（next-intl 格式化层；formatDate 返回可断言的稳定值）
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

// 剪贴板桩（复制一次性密码走 navigator.clipboard）
const mockWriteText = mock(async (_text: string) => {});
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: mockWriteText },
  configurable: true,
});

// mock.module 必须先于被测模块加载，故用动态 import（静态 import 会被提升到 mock 之前）
const { UserListPage, default: UsersPage } = await import("./page");

// ---------------------------------------------------------------------------
// 渲染 / 交互辅助（Radix 交互 helper 复制自 oauth-providers/page.test.tsx）
// ---------------------------------------------------------------------------
/** 冲刷 effect 内的异步数据加载（load 为 async） */
async function settle(times = 2) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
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

/** 挂载用户列表页并等待列表加载完成 */
async function render(ui: React.ReactElement = React.createElement(UserListPage)) {
  const handle = await mount(ui);
  await settle();
  return handle;
}

function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

/** Radix Dialog 内容经 portal 渲染在 document.body */
function dialogContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="dialog-content"]');
}

/** Radix AlertDialog 内容经 portal 渲染在 document.body */
function alertContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="alert-dialog-content"]');
}

function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function findButton(root: ParentNode, text: string): HTMLElement {
  const btn = Array.from(root.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn;
}

/** 文本精确匹配（页码按钮用，避免与行内数字内容混淆） */
function findExactButton(root: ParentNode, text: string): HTMLElement {
  const btn = Array.from(root.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent?.trim() === text);
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn;
}

/** 原生 setter + input 事件（React 受控输入） */
function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** 在已展开的下拉中选择选项 */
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

/** Radix Select：click 触发器 → pointerdown/up + click [role=option] */
async function selectOption(trigger: Element, optionText: string) {
  clickEl(trigger);
  await settle(1);
  await clickOption(optionText);
}

/** 最近一次 toast 文案（字典节点为 String 对象，取原始字符串比较） */
function lastToast(t: { mock: { calls: unknown[][] } }): string {
  return String(t.mock.calls.at(-1)?.[0]);
}

/** 工具栏搜索框（ListToolbar 以 admin-pages.search 作 aria-label） */
function searchInput(container: ParentNode): HTMLInputElement {
  return q<HTMLInputElement>(container, 'input[aria-label="搜索"]');
}

/** 最近一次写回的 URL */
function lastUrl(): string {
  return String(mockReplace.mock.calls.at(-1)?.[0]);
}

/** 第 rowIndex 行的行内按钮 */
function rowButton(container: ParentNode, rowIndex: number, text: string): HTMLElement {
  const row = q<HTMLElement>(container, `tbody tr:nth-child(${rowIndex + 1})`);
  return findButton(row, text);
}

/** 弹窗内 Select 触发器当前展示值 */
function dialogComboboxText(): string {
  return q<HTMLElement>(dialogContent(), '[role="combobox"]').textContent?.trim() ?? "";
}

// ---------------------------------------------------------------------------
// 测试数据：覆盖正常 / 已禁用 / 角色目录外三类用户
// ---------------------------------------------------------------------------
const ACTIVE_USER = {
  id: "u1",
  name: "张三",
  email: "zhangsan@example.com",
  phoneNumber: "18228523819",
  phoneNumberVerified: true,
  role: "admin",
  banned: false,
  createdAt: "2026-07-01T00:00:00.000Z",
  lastLoginMethod: "email",
};
const BANNED_USER = {
  id: "u2",
  name: "李四",
  email: null,
  phoneNumber: "15555307030",
  phoneNumberVerified: false,
  role: "normal-user",
  banned: true,
  createdAt: "2026-07-02T00:00:00.000Z",
  lastLoginMethod: null,
};
/** 角色目录外（自定义角色已删除）的用户：编辑角色应折叠为 normal-user */
const OFF_CATALOG_USER = {
  id: "u3",
  name: "王五",
  email: "wangwu@example.com",
  phoneNumber: null,
  phoneNumberVerified: false,
  role: "ghost-role",
  banned: false,
  createdAt: "2026-07-03T00:00:00.000Z",
  lastLoginMethod: "google",
};
const USERS = [ACTIVE_USER, BANNED_USER, OFF_CATALOG_USER];

const ROLES = [
  { id: "r1", name: "admin", enabled: true },
  { id: "r2", name: "normal-user", enabled: true },
  { id: "r3", name: "paid-user", enabled: true },
  { id: "r4", name: "custom-role", enabled: true },
  { id: "r5", name: "retired-role", enabled: false },
];

/** 列表成功返回（默认三行用户） */
function listOk(items: unknown[] = USERS, total = items.length) {
  return { ok: true, data: { items, total } };
}

beforeEach(() => {
  mockSearchParams = new URLSearchParams("");
  mockPush.mockClear();
  mockReplace.mockClear();
  mockToastSuccess.mockClear();
  mockToastError.mockClear();
  mockToastInfo.mockClear();
  mockRefresh.mockClear();
  mockUpdateName.mockReset();
  mockUpdateName.mockResolvedValue({ ok: true });
  mockDeleteUser.mockReset();
  mockDeleteUser.mockResolvedValue({ ok: true });
  mockBatchStatus.mockReset();
  mockBatchStatus.mockResolvedValue({ ok: true });
  mockBatchRole.mockReset();
  mockBatchRole.mockResolvedValue({ ok: true });
  mockBatchDelete.mockReset();
  mockBatchDelete.mockResolvedValue({ ok: true });
  mockImpersonate.mockReset();
  mockImpersonate.mockResolvedValue({ ok: true });
  mockGetLocalizedUrl.mockClear();
  mockGetLocalizedUrl.mockImplementation((path: string, locale: string) => `/${locale}${path}`);
  mockListUsers.mockReset();
  mockListUsers.mockResolvedValue(listOk());
  mockListRoles.mockReset();
  mockListRoles.mockResolvedValue({ ok: true, data: ROLES });
  mockUpdateRole.mockReset();
  mockUpdateRole.mockResolvedValue({ ok: true });
  mockToggleStatus.mockReset();
  mockToggleStatus.mockResolvedValue({ ok: true });
  mockResetPassword.mockReset();
  mockResetPassword.mockResolvedValue({ ok: true, data: { password: ONE_TIME_PASSWORD_FIXTURE } });
  mockWriteText.mockClear();
  mockWriteText.mockImplementation(async () => {});
});

// ---------------------------------------------------------------------------
// 列表加载 / 空态 / 错误态
// ---------------------------------------------------------------------------
describe("UserListPage 列表加载与状态（管理员打开用户列表）", () => {
  it("加载中展示骨架屏文案，加载完成后渲染用户行", async () => {
    let finish: (value: ActionResult) => void = () => {};
    mockListUsers.mockImplementationOnce(
      () =>
        new Promise<ActionResult>((resolve) => {
          finish = resolve;
        }),
    );
    const { container, unmount } = await mount(React.createElement(UserListPage));
    expect(container.textContent).toContain("加载中...");
    expect(container.textContent).not.toContain("张三");

    await act(async () => {
      finish(listOk());
    });
    await settle();
    expect(container.textContent).toContain("张三");
    unmount();
  });

  it("渲染表头与用户字段，空值回退 '-'，单页时不渲染分页条", async () => {
    const { container, unmount } = await render();
    for (const header of ["用户名", "邮箱", "角色", "状态", "最近登录方式", "创建时间", "操作"]) {
      expect(container.textContent).toContain(header);
    }
    const rows = Array.from(container.querySelectorAll<HTMLElement>("tbody tr"));
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("张三");
    expect(rows[0]?.textContent).toContain("zhangsan@example.com");
    expect(rows[0]?.textContent).toContain("正常");
    expect(rows[0]?.textContent).toContain("2026-07-01T00:00:00.000Z");
    // 邮箱 / 最近登录方式为空的数据以 "-" 回退，禁用用户展示禁用徽章
    expect(rows[1]?.textContent).toContain("李四");
    expect(rows[1]?.textContent).toContain("已禁用");
    expect(rows[1]?.textContent).toContain("-");
    // 3 条数据仅 1 页 → 分页条不渲染
    expect(container.querySelector('button[aria-label="上一页"]')).toBeNull();
    unmount();
  });

  it("空列表展示空态文案而非无结果", async () => {
    mockListUsers.mockResolvedValue(listOk([], 0));
    const { container, unmount } = await render();
    expect(container.textContent).toContain("暂无数据");
    expect(container.textContent).not.toContain("未找到匹配结果");
    // 无数据时分页条隐藏
    expect(container.querySelector('button[aria-label="下一页"]')).toBeNull();
    unmount();
  });

  it("带搜索词但无结果时展示无结果提示", async () => {
    mockSearchParams = new URLSearchParams("search=zzz");
    mockListUsers.mockResolvedValue(listOk([], 0));
    const { container, unmount } = await render();
    expect(container.textContent).toContain("未找到匹配结果");
    expect(container.textContent).not.toContain("暂无数据");
    unmount();
  });

  it("查询失败展示服务端错误并可重试恢复", async () => {
    mockListUsers.mockResolvedValueOnce({ ok: false, error: { message: "数据库连接失败" } });
    const { container, unmount } = await render();
    expect(container.textContent).toContain("数据库连接失败");
    expect(container.textContent).toContain("重试");

    clickEl(findButton(container, "重试"));
    await settle();
    expect(container.textContent).toContain("张三");
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("查询抛异常时收敛为查询失败文案，重试可恢复", async () => {
    mockListUsers.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const { container, unmount } = await render();
    expect(container.textContent).toContain("查询失败");
    // 异常细节不外泄到界面
    expect(container.textContent).not.toContain("ECONNREFUSED");
    expect(container.textContent).not.toContain("加载中...");

    clickEl(findButton(container, "重试"));
    await settle();
    expect(container.textContent).toContain("张三");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// URL 双向同步
// ---------------------------------------------------------------------------
describe("UserListPage URL 双向同步（可刷新保持 / 可深链分享）", () => {
  it("从 URL 初值解析页码 / 搜索 / 角色别名 / 登录方式 / 状态", async () => {
    mockSearchParams = new URLSearchParams("page=3&search=zhang&role=user&loginMethod=casdoor&status=banned");
    mockListUsers.mockResolvedValue(listOk(USERS, 200));
    const { container, unmount } = await render();
    // role=user 别名 → normal-user；status=banned → banned: true
    expect(mockListUsers).toHaveBeenCalledWith({
      page: 3,
      pageSize: 20,
      keyword: "zhang",
      role: "normal-user",
      loginMethod: "casdoor",
      banned: true,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    // A-71：角色筛选选项来自角色目录（原始角色名）；A-72：登录方式来自 provider 表
    expect(findButton(container, "normal-user")).toBeDefined();
    expect(findButton(container, "Casdoor")).toBeDefined();
    expect(findButton(container, "已禁用")).toBeDefined();
    expect(searchInput(container).value).toBe("zhang");
    unmount();
  });

  it("非法页码回退第 1 页；角色/登录方式自由值透传（目录化后不在前端收口）", async () => {
    mockSearchParams = new URLSearchParams("page=abc&role=bogus&loginMethod=bogus&status=bogus");
    const { container, unmount } = await render();
    // A-71/A-72：角色支持自定义目录角色、登录方式随 provider 表变化——未知值由服务端
    // 参数化查询自然返回空集，前端不再按白名单回退（深链可继续解析）
    expect(mockListUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      role: "bogus",
      loginMethod: "bogus",
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    expect(findButton(container, "全部状态")).toBeDefined();
    unmount();
  });

  it("提交搜索写回 URL 并回到第 1 页", async () => {
    mockSearchParams = new URLSearchParams("page=3");
    mockListUsers.mockResolvedValue(listOk(USERS, 200));
    const { container, unmount } = await render();
    setInput(searchInput(container), "  zhangsan  ");
    clickEl(q(container, 'button[aria-label="搜索"]'));
    await settle();
    expect(lastUrl()).toBe("/zh-CN/admin/users?search=zhangsan");
    expect(mockListUsers).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: "zhangsan",
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    unmount();
  });

  it("三个筛选切换各自写回 URL 并回到第 1 页", async () => {
    mockSearchParams = new URLSearchParams("page=3");
    mockListUsers.mockResolvedValue(listOk(USERS, 200));
    const { container, unmount } = await render();

    await selectOption(findButton(container, "全部角色"), "admin");
    expect(lastUrl()).toBe("/zh-CN/admin/users?role=admin");

    await selectOption(findButton(container, "全部登录方式"), "Casdoor");
    expect(lastUrl()).toBe("/zh-CN/admin/users?role=admin&loginMethod=casdoor");

    await selectOption(findButton(container, "全部状态"), "已禁用");
    expect(lastUrl()).toBe("/zh-CN/admin/users?role=admin&loginMethod=casdoor&status=banned");
    expect(mockListUsers).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      role: "admin",
      loginMethod: "casdoor",
      banned: true,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    unmount();
  });

  it("重置清空搜索与三个筛选并写回无 query 的 URL", async () => {
    mockSearchParams = new URLSearchParams("page=3&search=zhang&role=admin&loginMethod=email&status=banned");
    mockListUsers.mockResolvedValue(listOk(USERS, 200));
    const { container, unmount } = await render();

    clickEl(findExactButton(container, "重置"));
    await settle();

    expect(lastUrl()).toBe("/zh-CN/admin/users");
    expect(searchInput(container).value).toBe("");
    expect(findButton(container, "全部角色")).toBeDefined();
    expect(findButton(container, "全部登录方式")).toBeDefined();
    expect(findButton(container, "全部状态")).toBeDefined();
    expect(findButton(container, "全部绑定状态")).toBeDefined();
    expect(findButton(container, "全部验证状态")).toBeDefined();
    expect(mockListUsers).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    unmount();
  });

  it("手机号列展示号码与验证徽标，未绑定显示占位符", async () => {
    const { container, unmount } = await render();

    // 表头含手机号列
    expect(container.querySelector("thead")?.textContent).toContain("手机号");
    // 已绑定 + 已验证
    expect(container.textContent).toContain("18228523819");
    expect(container.textContent).toContain("已验证");
    // 已绑定未验证
    expect(container.textContent).toContain("15555307030");
    expect(container.textContent).toContain("未验证");
    // 未绑定占位
    expect(container.textContent).toContain("—");
    unmount();
  });

  it("手机号绑定 / 验证筛选写回 URL 并透传布尔筛选", async () => {
    mockSearchParams = new URLSearchParams("");
    mockListUsers.mockResolvedValue(listOk(USERS, 3));
    const { container, unmount } = await render();

    await selectOption(findButton(container, "全部绑定状态"), "已绑定");
    expect(lastUrl()).toBe("/zh-CN/admin/users?phoneBound=bound");

    await selectOption(findButton(container, "全部验证状态"), "未验证");
    expect(lastUrl()).toBe("/zh-CN/admin/users?phoneBound=bound&phoneVerified=unverified");
    expect(mockListUsers).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      phoneBound: true,
      phoneVerified: false,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    unmount();
  });

  it("深链解析手机号筛选（phoneBound=unbound / phoneVerified=verified）", async () => {
    mockSearchParams = new URLSearchParams("phoneBound=unbound&phoneVerified=verified");
    mockListUsers.mockResolvedValue(listOk(USERS, 0));
    const { container, unmount } = await render();

    expect(findButton(container, "未绑定")).toBeDefined();
    expect(mockListUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      phoneBound: false,
      phoneVerified: true,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    unmount();
  });

  it("导出当前页 CSV 含手机号与验证状态", async () => {
    const createObjectURL = mock((_blob: Blob) => "blob:csv");
    const revokeObjectURL = mock((_url: string) => {});
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = mock(() => {});
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = clickSpy;

    try {
      const { container, unmount } = await render();
      clickEl(findButton(container, "导出当前页"));
      await settle(1);

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
      const csv = await blob.text();
      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv).toContain("手机号");
      expect(csv).toContain("18228523819");
      expect(csv).toContain("15555307030");
      expect(lastToast(mockToastSuccess)).toContain("3");
      unmount();
    } finally {
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });
});

// ---------------------------------------------------------------------------
// 行操作与弹窗
// ---------------------------------------------------------------------------
describe("UserListPage 行操作与弹窗（管理员维护单个用户）", () => {
  it("详情跳转到本地化详情页", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "详情"));
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/admin/users/u1");
    unmount();
  });

  it("编辑弹窗保留角色目录内的原值", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);
    expect(dialogContent().textContent).toContain("编辑用户");
    expect(dialogComboboxText()).toContain("admin");
    unmount();
  });

  it("编辑弹窗把角色目录外的用户折叠为 normal-user", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 2, "编辑"));
    await settle(1);
    expect(dialogComboboxText()).toContain("normal-user");
    unmount();
  });

  it("编辑弹窗取消关闭且不保存", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "取消"));
    await settle(1);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockUpdateRole).not.toHaveBeenCalled();
    unmount();
  });

  it("角色下拉列出系统角色目录（含自定义与禁用后缀）并保存成功", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);

    // 展开角色下拉：目录内含自定义角色，禁用角色带后缀
    clickEl(q<HTMLElement>(dialogContent(), '[role="combobox"]'));
    await settle(1);
    expect(document.body.textContent).toContain("custom-role");
    expect(document.body.textContent).toContain("retired-role");
    expect(document.body.textContent).toContain("（已禁用）");

    await clickOption("paid-user");
    clickEl(findExactButton(dialogContent(), "保存"));
    await settle();

    expect(mockUpdateRole).toHaveBeenCalledWith({ userId: "u1", role: "paid-user" });
    expect(lastToast(mockToastSuccess)).toBe("用户已更新");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("编辑保存失败提示服务端错误且弹窗保留", async () => {
    mockUpdateRole.mockResolvedValueOnce({ ok: false, error: { message: "角色不存在" } });
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);
    await selectOption(q<HTMLElement>(dialogContent(), '[role="combobox"]'), "paid-user");
    clickEl(findExactButton(dialogContent(), "保存"));
    await settle();

    expect(lastToast(mockToastError)).toBe("角色不存在");
    expect(dialogContent()).not.toBeNull();
    expect(mockListUsers).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("重置密码弹窗打开展示确认文案且不发起重置", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "重置密码"));
    await settle(1);

    expect(dialogContent().textContent).toContain("重置密码：张三");
    expect(document.body.textContent).toContain("是否确认对该用户进行密码重置？");
    expect(document.body.textContent).toContain("重置后将生成一次性新密码（仅展示一次），用户原密码立即失效。");
    expect(mockResetPassword).not.toHaveBeenCalled();

    clickEl(findExactButton(dialogContent(), "取消"));
    await settle(1);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    unmount();
  });

  it("重置密码生成中展示进行时文案，成功后展示一次性密码并可复制", async () => {
    let finish: (value: ActionResult) => void = () => {};
    mockResetPassword.mockImplementationOnce(
      () =>
        new Promise<ActionResult>((resolve) => {
          finish = resolve;
        }),
    );
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "重置密码"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "重置密码"));
    await settle(1);
    // 生成中：进行时文案，且确认按钮锁定
    expect(dialogContent().textContent).toContain("正在生成新密码…");
    expect(findExactButton(dialogContent(), "重置中...").hasAttribute("disabled")).toBe(true);

    await act(async () => {
      finish({ ok: true, data: { password: ONE_TIME_PASSWORD_FIXTURE } });
    });
    await settle();

    expect(mockResetPassword).toHaveBeenCalledWith({ userId: "u1" });
    expect(dialogContent().textContent).toContain(ONE_TIME_PASSWORD_FIXTURE);
    expect(lastToast(mockToastSuccess)).toBe("密码已重置");

    // 复制一次性密码成功
    clickEl(findExactButton(dialogContent(), "复制密码"));
    await settle();
    expect(mockWriteText).toHaveBeenCalledWith(ONE_TIME_PASSWORD_FIXTURE);
    expect(lastToast(mockToastSuccess)).toBe("已复制");
    unmount();
  });

  it("复制一次性密码失败提示复制失败", async () => {
    mockWriteText.mockRejectedValueOnce(new Error("clipboard denied"));
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "重置密码"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "重置密码"));
    await settle();
    clickEl(findExactButton(dialogContent(), "复制密码"));
    await settle();

    expect(lastToast(mockToastError)).toBe("复制失败");
    unmount();
  });

  it("重置密码失败提示服务端错误且不展示密码", async () => {
    mockResetPassword.mockResolvedValueOnce({ ok: false, error: { message: "该用户不支持重置" } });
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "重置密码"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "重置密码"));
    await settle();

    expect(lastToast(mockToastError)).toBe("该用户不支持重置");
    expect(dialogContent().textContent).toContain("是否确认对该用户进行密码重置？");
    expect(dialogContent().textContent).not.toContain(ONE_TIME_PASSWORD_FIXTURE);
    // 失败后可再次点击（未锁定）
    expect(findExactButton(dialogContent(), "重置密码").hasAttribute("disabled")).toBe(false);
    unmount();
  });

  it("Esc 关闭各弹窗：编辑/重置/新建走 onOpenChange 收口", async () => {
    const { container, unmount } = await render();
    const pressEscape = async () => {
      await act(async () => {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      await settle(1);
    };

    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);
    expect(dialogContent()).toBeDefined();
    await pressEscape();
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();

    clickEl(rowButton(container, 0, "重置密码"));
    await settle(1);
    await pressEscape();
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();

    clickEl(findButton(container, "新建用户"));
    await settle(1);
    await pressEscape();
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockCreateUser).not.toHaveBeenCalled();
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 启用 / 禁用
// ---------------------------------------------------------------------------
describe("UserListPage 启用与禁用（管理员停用或恢复账号）", () => {
  it("对已禁用用户确认启用：二次确认文案与动作参数正确、成功后刷新列表", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 1, "启用"));
    await settle(1);

    expect(alertContent().textContent).toContain("确定启用该用户？");
    expect(alertContent().textContent).toContain("李四");

    clickEl(findExactButton(alertContent(), "启用"));
    await settle();

    expect(mockToggleStatus).toHaveBeenCalledWith({ userId: "u2", disabled: false });
    expect(lastToast(mockToastSuccess)).toBe("已启用");
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("对正常用户禁用：打开原因/时长弹窗，填原因选时长后按入参提交", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "禁用"));
    await settle(1);

    // 禁用不再走确认框，而是详情页同款封禁弹窗
    const dialog = dialogContent();
    expect(dialog.textContent).toContain("禁用账号");
    expect(dialog.textContent).toContain("将禁用该账号并立即销毁其全部会话与 API Key，确认继续？");
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();

    const reason = q<HTMLInputElement>(dialog, "#ban-reason");
    expect(reason.value).toBe(ADMIN_DEFAULT_BAN_REASON);
    setInput(reason, "恶意刷单");
    await selectOption(q<HTMLElement>(dialog, "#ban-duration"), "7 天");
    clickEl(findExactButton(dialog, "确认"));
    await settle();

    expect(mockToggleStatus).toHaveBeenCalledWith({
      userId: "u1",
      disabled: true,
      banReason: "恶意刷单",
      banExpiresIn: 7 * 86_400,
    });
    expect(lastToast(mockToastSuccess)).toBe("已禁用");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("禁用默认提交：永久封禁不传 banExpiresIn，原因为契约默认值", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "禁用"));
    await settle(1);

    const dialog = dialogContent();
    clickEl(findExactButton(dialog, "确认"));
    await settle();

    expect(mockToggleStatus).toHaveBeenCalledWith({
      userId: "u1",
      disabled: true,
      banReason: ADMIN_DEFAULT_BAN_REASON,
    });
    unmount();
  });

  it("取消封禁 / 启用确认不调用动作", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "禁用"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "取消"));
    await settle(1);

    expect(mockToggleStatus).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    unmount();
  });

  it("封禁失败提示服务端错误且弹窗保留", async () => {
    mockToggleStatus.mockResolvedValueOnce({ ok: false, error: { message: "用户不存在" } });
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "禁用"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "确认"));
    await settle();

    expect(lastToast(mockToastError)).toBe("用户不存在");
    expect(dialogContent()).not.toBeNull();
    expect(mockListUsers).toHaveBeenCalledTimes(1);
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 分页与页面导出
// ---------------------------------------------------------------------------
describe("UserListPage 分页（多页数据翻页）", () => {
  it("numbered 分页：首页禁用上一页、页码与上下页写回 URL", async () => {
    mockListUsers.mockResolvedValue(listOk(USERS, 200));
    const { container, unmount } = await render();

    // 总 10 页 → 页码序列含省略号；首页上一页禁用
    expect(container.textContent).toContain("…");
    expect(q<HTMLButtonElement>(container, 'button[aria-label="上一页"]').hasAttribute("disabled")).toBe(true);

    clickEl(findExactButton(container, "2"));
    await settle();
    expect(lastUrl()).toBe("/zh-CN/admin/users?page=2");
    expect(mockListUsers).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      sortBy: "createdAt",
      sortDirection: "desc",
    });

    clickEl(q(container, 'button[aria-label="下一页"]'));
    await settle();
    expect(lastUrl()).toBe("/zh-CN/admin/users?page=3");

    clickEl(q(container, 'button[aria-label="上一页"]'));
    await settle();
    expect(lastUrl()).toBe("/zh-CN/admin/users?page=2");
    unmount();
  });

  it("默认导出在 Suspense 边界内渲染页面", async () => {
    const { container, unmount } = await render(React.createElement(UsersPage));
    expect(container.textContent).toContain("用户列表");
    expect(container.textContent).toContain("张三");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// A-49 新建用户（服务端一次性密码）+ A-37 待改密徽标
// ---------------------------------------------------------------------------
describe("UserListPage 新建用户与待改密徽标", () => {
  it("新建用户：弹窗提交调用 adminCreateUser 并展示一次性密码", async () => {
    const { container, unmount } = await render();
    clickEl(findButton(container, "新建用户"));
    await settle(1);
    const emailInput = q<HTMLInputElement>(dialogContent(), "#create-user-email");
    const nameInput = q<HTMLInputElement>(dialogContent(), "#create-user-name");
    setInput(emailInput, "new@example.com");
    setInput(nameInput, "新同事");
    await settle(1);
    clickEl(findExactButton(dialogContent(), "新建用户"));
    await settle();

    expect(mockCreateUser).toHaveBeenCalledWith({
      email: "new@example.com",
      name: "新同事",
      role: "normal-user",
    });
    expect(dialogContent().textContent).toContain(ONE_TIME_PASSWORD_FIXTURE);
    expect(lastToast(mockToastSuccess)).toBe("用户已创建");

    // 复制一次性密码
    clickEl(findExactButton(dialogContent(), "复制密码"));
    await settle();
    expect(mockWriteText).toHaveBeenCalledWith(ONE_TIME_PASSWORD_FIXTURE);
    unmount();
  });

  it("新建用户：邮箱/姓名为空时提交按钮禁用", async () => {
    const { container, unmount } = await render();
    clickEl(findButton(container, "新建用户"));
    await settle(1);
    const submit = findExactButton(dialogContent(), "新建用户");
    expect(submit.hasAttribute("disabled")).toBe(true);
    unmount();
  });

  it("新建用户：复制一次性密码失败 → 提示复制失败", async () => {
    mockWriteText.mockRejectedValueOnce(new Error("clipboard denied"));
    const { container, unmount } = await render();
    clickEl(findButton(container, "新建用户"));
    await settle(1);
    setInput(q<HTMLInputElement>(dialogContent(), "#create-user-email"), "new@example.com");
    setInput(q<HTMLInputElement>(dialogContent(), "#create-user-name"), "新同事");
    await settle(1);
    clickEl(findExactButton(dialogContent(), "新建用户"));
    await settle();
    clickEl(findExactButton(dialogContent(), "复制密码"));
    await settle();
    expect(lastToast(mockToastError)).toBe("复制失败");
    unmount();
  });

  it("新建用户：取消关闭弹窗并清空输入", async () => {
    const { container, unmount } = await render();
    clickEl(findButton(container, "新建用户"));
    await settle(1);
    setInput(q<HTMLInputElement>(dialogContent(), "#create-user-email"), "temp@example.com");
    await settle(1);
    clickEl(findExactButton(dialogContent(), "取消"));
    await settle();
    // 再次打开：草稿已清空
    clickEl(findButton(container, "新建用户"));
    await settle(1);
    expect(q<HTMLInputElement>(dialogContent(), "#create-user-email").value).toBe("");
    unmount();
  });

  it("A-37：mustChangePassword=true 的行展示待改密徽标", async () => {
    mockListUsers.mockResolvedValue(listOk([{ ...ACTIVE_USER, mustChangePassword: true }], 1));
    const { container, unmount } = await render();
    expect(container.textContent).toContain("待改密");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// A02：姓名编辑 / 删除 / 伪装登录 / 多选批量
// ---------------------------------------------------------------------------
/** 单元格选择框（Radix Checkbox 渲染为 role="checkbox" 的按钮） */
function rowCheckbox(container: ParentNode, rowIndex: number): HTMLElement {
  const row = q<HTMLElement>(container, `tbody tr:nth-child(${rowIndex + 1})`);
  return q<HTMLElement>(row, '[role="checkbox"]');
}
/** 表头全选框 */
function headerCheckbox(container: ParentNode): HTMLElement {
  return q<HTMLElement>(container, 'thead [role="checkbox"]');
}

describe("UserListPage 姓名编辑（A02：管理员改姓名 / 角色）", () => {
  it("修改姓名保存成功：只提交姓名并刷新列表", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);

    setInput(q<HTMLInputElement>(dialogContent(), "#edit-user-name"), "张三丰");
    await settle(1);
    clickEl(findExactButton(dialogContent(), "保存"));
    await settle();

    expect(mockUpdateName).toHaveBeenCalledWith({ userId: "u1", displayName: "张三丰" });
    expect(mockUpdateRole).not.toHaveBeenCalled();
    expect(lastToast(mockToastSuccess)).toBe("用户已更新");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("姓名与角色同时修改：两个 action 各调用一次", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);

    setInput(q<HTMLInputElement>(dialogContent(), "#edit-user-name"), "张三丰");
    await settle(1);
    await selectOption(q<HTMLElement>(dialogContent(), '[role="combobox"]'), "paid-user");
    clickEl(findExactButton(dialogContent(), "保存"));
    await settle();

    expect(mockUpdateName).toHaveBeenCalledWith({ userId: "u1", displayName: "张三丰" });
    expect(mockUpdateRole).toHaveBeenCalledWith({ userId: "u1", role: "paid-user" });
    expect(lastToast(mockToastSuccess)).toBe("用户已更新");
    unmount();
  });

  it("姓名清空后保存：提示校验错误且不提交", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);

    setInput(q<HTMLInputElement>(dialogContent(), "#edit-user-name"), "   ");
    await settle(1);
    clickEl(findExactButton(dialogContent(), "保存"));
    await settle();

    expect(lastToast(mockToastError)).toBe("请输入姓名");
    expect(mockUpdateName).not.toHaveBeenCalled();
    expect(mockUpdateRole).not.toHaveBeenCalled();
    expect(dialogContent()).not.toBeNull();
    unmount();
  });

  it("姓名保存失败提示服务端错误且弹窗保留", async () => {
    mockUpdateName.mockResolvedValueOnce({ ok: false, error: { message: "姓名包含非法字符" } });
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "编辑"));
    await settle(1);

    setInput(q<HTMLInputElement>(dialogContent(), "#edit-user-name"), "张三丰");
    await settle(1);
    clickEl(findExactButton(dialogContent(), "保存"));
    await settle();

    expect(lastToast(mockToastError)).toBe("姓名包含非法字符");
    expect(dialogContent()).not.toBeNull();
    unmount();
  });
});

describe("UserListPage 删除用户（A02：列表删除入口）", () => {
  it("确认删除：调用 adminDeleteUser 并刷新列表", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "删除用户"));
    await settle(1);
    expect(alertContent().textContent).toContain("软删除");

    clickEl(findButton(alertContent(), "删除用户"));
    await settle();

    expect(mockDeleteUser).toHaveBeenCalledWith("u1");
    expect(lastToast(mockToastSuccess)).toBe("用户已删除");
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("取消删除：不提交且关闭确认框", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "删除用户"));
    await settle(1);
    clickEl(findExactButton(alertContent(), "取消"));
    await settle();

    expect(mockDeleteUser).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    unmount();
  });

  it("删除失败提示服务端错误", async () => {
    mockDeleteUser.mockResolvedValueOnce({ ok: false, error: { message: "用户不存在" } });
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "删除用户"));
    await settle(1);
    clickEl(findButton(alertContent(), "删除用户"));
    await settle();

    expect(lastToast(mockToastError)).toBe("用户不存在");
    expect(mockListUsers).toHaveBeenCalledTimes(1);
    unmount();
  });
});

describe("UserListPage 伪装登录（A02：以该用户身份进入）", () => {
  it("确认后调用共享 impersonation 入口并跳转控制台", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "以该用户身份进入"));
    await settle(1);
    clickEl(findButton(alertContent(), "以该用户身份进入"));
    await settle();

    expect(mockImpersonate).toHaveBeenCalledWith("u1");
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/dashboard");
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("取消伪装登录：不发起身份切换", async () => {
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "以该用户身份进入"));
    await settle(1);
    clickEl(findExactButton(alertContent(), "取消"));
    await settle();

    expect(mockImpersonate).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    unmount();
  });

  it("身份切换失败提示服务端文案", async () => {
    mockImpersonate.mockResolvedValueOnce({ ok: false, message: "无权切换身份" });
    const { container, unmount } = await render();
    clickEl(rowButton(container, 0, "以该用户身份进入"));
    await settle(1);
    clickEl(findButton(alertContent(), "以该用户身份进入"));
    await settle();

    expect(lastToast(mockToastError)).toBe("无权切换身份");
    expect(mockReplace).not.toHaveBeenCalled();
    unmount();
  });
});

describe("UserListPage 多选与批量动作（A02）", () => {
  it("表头全选 / 取消全选切换当前页所有行", async () => {
    const { container, unmount } = await render();
    clickEl(headerCheckbox(container));
    await settle(1);
    expect(container.textContent).toContain("已选 3 项");

    clickEl(headerCheckbox(container));
    await settle(1);
    expect(container.textContent).not.toContain("已选 3 项");
    expect(container.textContent).not.toContain("批量改状态");
    unmount();
  });

  it("翻页清空已选并提示", async () => {
    mockListUsers.mockResolvedValue(listOk(USERS, 200));
    const { container, unmount } = await render();
    clickEl(rowCheckbox(container, 0));
    await settle(1);
    expect(container.textContent).toContain("已选 1 项");

    clickEl(q<HTMLButtonElement>(container, 'button[aria-label="下一页"]'));
    await settle();

    expect(lastToast(mockToastInfo)).toBe("翻页已清空所选用户");
    expect(container.textContent).not.toContain("已选 1 项");
    unmount();
  });

  it("单批超过 50 人：前端直接拒绝且不打开确认框", async () => {
    const many = Array.from({ length: 51 }, (_, index) => ({
      ...ACTIVE_USER,
      id: `bulk-${index}`,
      name: `用户${index}`,
    }));
    mockListUsers.mockResolvedValue(listOk(many, many.length));
    const { container, unmount } = await render();
    clickEl(headerCheckbox(container));
    await settle(1);

    clickEl(findButton(container, "批量删除"));
    await settle(1);

    expect(lastToast(mockToastError)).toBe("单批最多 50 个用户，请减少选择");
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockBatchDelete).not.toHaveBeenCalled();
    unmount();
  });

  it("批量改状态：选目标状态后确认提交并刷新", async () => {
    const { container, unmount } = await render();
    clickEl(rowCheckbox(container, 0));
    clickEl(rowCheckbox(container, 1));
    await settle(1);
    expect(container.textContent).toContain("已选 2 项");

    clickEl(findButton(container, "批量改状态"));
    await settle(1);
    await selectOption(q<HTMLElement>(dialogContent(), '[role="combobox"]'), "禁用");
    clickEl(findExactButton(dialogContent(), "执行"));
    await settle();

    expect(mockBatchStatus).toHaveBeenCalledWith({ ids: ["u1", "u2"], disabled: true });
    expect(lastToast(mockToastSuccess)).toBe("批量操作完成，影响 2 条");
    expect(mockListUsers).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("批量改角色：选目标角色后确认提交", async () => {
    const { container, unmount } = await render();
    clickEl(rowCheckbox(container, 0));
    await settle(1);

    clickEl(findButton(container, "批量改角色"));
    await settle(1);
    await selectOption(q<HTMLElement>(dialogContent(), '[role="combobox"]'), "custom-role");
    clickEl(findExactButton(dialogContent(), "执行"));
    await settle();

    expect(mockBatchRole).toHaveBeenCalledWith({ ids: ["u1"], role: "custom-role" });
    unmount();
  });

  it("批量删除：取消不提交，确认后调用 adminBatchDelete", async () => {
    const { container, unmount } = await render();
    clickEl(rowCheckbox(container, 0));
    clickEl(rowCheckbox(container, 2));
    await settle(1);

    clickEl(findButton(container, "批量删除"));
    await settle(1);
    clickEl(findExactButton(alertContent(), "取消"));
    await settle();
    expect(mockBatchDelete).not.toHaveBeenCalled();

    clickEl(findButton(container, "批量删除"));
    await settle(1);
    clickEl(findButton(alertContent(), "执行"));
    await settle();

    expect(mockBatchDelete).toHaveBeenCalledWith({ ids: ["u1", "u3"] });
    expect(lastToast(mockToastSuccess)).toBe("批量操作完成，影响 2 条");
    unmount();
  });

  it("清空选择与取消批量编辑：收起操作条且不提交", async () => {
    const { container, unmount } = await render();
    clickEl(rowCheckbox(container, 0));
    await settle(1);
    expect(container.textContent).toContain("已选 1 项");

    clickEl(findButton(container, "清空选择"));
    await settle(1);
    expect(container.textContent).not.toContain("已选 1 项");

    clickEl(rowCheckbox(container, 0));
    await settle(1);
    clickEl(findButton(container, "批量改状态"));
    await settle(1);
    clickEl(findExactButton(dialogContent(), "取消"));
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockBatchStatus).not.toHaveBeenCalled();
    unmount();
  });

  it("确认时选择已被清空：关闭弹窗且不提交", async () => {
    const { container, unmount } = await render();
    clickEl(rowCheckbox(container, 0));
    await settle(1);

    clickEl(findButton(container, "批量删除"));
    await settle(1);
    expect(alertContent()).toBeDefined();

    // 弹窗打开期间全选再取消全选 → 选择清空（并发路径：确认时已无选中）
    clickEl(headerCheckbox(container));
    clickEl(headerCheckbox(container));
    await settle(1);

    clickEl(findButton(alertContent(), "执行"));
    await settle();

    expect(mockBatchDelete).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    unmount();
  });
});
