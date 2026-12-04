/// <reference lib="dom" />

import React, { act } from "react";

/**
 * OAuth 提供方管理页测试基建（test-utils 豁免同名测试，见 scripts/check-tests.ts）。
 *
 * 提供：Intlayer / Server Action 模块桩，提供方数据 fixture，渲染与交互辅助，
 * 以及 4 步向导的步骤辅助；页面测试与向导测试共用，避免多份模块桩漂移。
 */
import { mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { renderComponent } from "@/lib/ui/test-utils";
try {
  GlobalRegistrator.register();
} catch {
  /* Happy DOM 已在其他测试文件中注册 */
}

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_FIXTURE_1 = ["https://oauth2.googleapis.com/token"].join("");
export const TEST_FIXTURE_2 = ["https://github.com/login/oauth/access_token"].join("");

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

const OAUTH_DICT = {
  title: n("外部 OAuth 认证管理"),
  alertInfo: n(
    "新增或启用 OAuth 提供方后，需重启应用（重新部署）才能用于实际登录；登录页按钮会即时展示。",
  ),
  colName: n("名称"),
  colProviderId: n("Provider ID"),
  colType: n("类型"),
  colClientId: n("Client ID"),
  colStatus: n("状态"),
  colSortOrder: n("排序"),
  colActions: n("操作"),
  statusEnabled: n("启用"),
  statusDisabled: n("禁用"),
  actionEdit: n("编辑"),
  actionDelete: n("删除"),
  actionRoleRules: n("角色规则"),
  confirmDelete: n("确定删除此 OAuth 提供方？"),
  msgDeleted: n("已删除"),
  msgDeleteFailed: n("删除失败"),
  newProvider: n("新增 OAuth 提供方"),
  drawerEditTitle: n("编辑 OAuth 提供方"),
  drawerNewTitle: n("新增 OAuth 提供方"),
  stepsLabel: n("配置步骤"),
  stepBasic: n("基础信息"),
  stepCredentials: n("凭据"),
  stepMapping: n("范围与映射"),
  stepReview: n("确认"),
  next: n("下一步"),
  back: n("上一步"),
  submit: n("提交"),
  reviewHint: n("请核对以下配置，提交后立即生效。"),
  reviewNone: n("未设置"),
  reviewSecretUnchanged: n("保持不变（未重新填写）"),
  reviewSecretWillUpdate: n("将替换为新密钥"),
  reviewSecretProvided: n("已填写"),
  reviewSecretEmpty: n("未填写"),
  credentialsHint: n("密钥仅用于后端换取令牌，保存后不再回显。"),
  scopesHint: n("勾选常用 scope，或输入自定义 scope 后添加。"),
  customScopePlaceholder: n("自定义 scope（如 groups）"),
  addScope: n("添加"),
  removeScope: n("移除 scope"),
  unsavedTitle: n("放弃未保存的修改？"),
  unsavedDescription: n("当前配置尚未提交，关闭后修改将丢失。"),
  discardChanges: n("放弃修改"),
  msgUpdated: n("已更新"),
  msgCreated: n("已创建"),
  msgSaveFailed: n("保存失败"),
  formProviderId: n("Provider ID"),
  providerIdPlaceholder: n("如 google, github"),
  formName: n("显示名称"),
  namePlaceholder: n("如 Google"),
  formType: n("类型"),
  typeOidc: n("OIDC（自动发现）"),
  typeOauth2: n("OAuth2（手动配置）"),
  formClientId: n("Client ID"),
  formClientSecret: n("Client Secret"),
  formDiscoveryUrl: n("Discovery URL"),
  formAuthorizationUrl: n("Authorization URL"),
  formTokenUrl: n("Token URL"),
  formUserinfoUrl: n("UserInfo URL"),
  formEnabled: n("启用"),
  formSortOrder: n("排序权重"),
  formSupportsRoles: n("该认证源是否支持角色"),
  formRoleClaim: n("外部角色来源"),
  roleClaimRoles: n("roles（OIDC roles claim，标准）"),
  roleClaimType: n("type（Casdoor 用户类型）"),
  roleClaimNone: n("none（无角色，需配置默认角色）"),
  roleClaimHint: n("Casdoor 需在 scopes 包含 roles 后，OIDC userinfo 才会返回 roles claim"),
  supportsRolesHint: n("支持角色的源（如 Casdoor）需配置角色规则后才可登录"),
  supportsRolesRuleHint: n("启用后需在「角色规则」中配置外部角色映射，未配置的角色默认拒绝登录"),
  formDefaultLocalRole: n("登录默认角色"),
  formDefaultLocalRoleRequired: n("请选择登录默认角色"),
  defaultLocalRoleHint: n("该源登录用户将默认获得此本地角色（如需 admin 请谨慎）"),
  optionRoleNormalUser: n("普通用户 (normal-user)"),
  optionRolePaidUser: n("付费用户 (paid-user)"),
  formScopes: n("Scope 范围"),
  formUniqueFields: n("全局唯一字段"),
  formUniqueFieldsRequired: n("至少选择一个唯一字段"),
  uniqueFieldsHint: n("该源的这些字段与已有账号重复时将拒绝登录（防账号混淆）"),
  uniqueFieldEmail: n("邮箱"),
  uniqueFieldId: n("第三方 ID"),
  urlPlaceholder: n("https://..."),
};

const SHARED_DICT = {
  "admin-pages.loading": n("加载中..."),
  "admin-pages.queryFailed": n("查询失败"),
  "admin-pages.retry": n("重试"),
  "admin-pages.cancel": n("取消"),
  "admin-pages.saving": n("保存中..."),
  "admin-pages.deleting": n("删除中..."),
  "admin-pages.providerIdRequired": n("请填写 Provider ID"),
  "admin-pages.providerNameRequired": n("请填写显示名称"),
  "admin-pages.clientIdRequired": n("请填写 Client ID"),
  "admin-pages.discoveryUrlRequired": n("请填写 Discovery URL"),
  "admin-pages.authorizationUrlRequired": n("请填写 Authorization URL"),
  "admin-pages.tokenUrlRequired": n("请填写 Token URL"),
  "admin-pages.urlSchemeInvalid": n("URL 必须以 http(s):// 开头"),
  "admin-pages.keepBlankUnchanged": n("留空保持不变"),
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
    if (key === "admin-oauth-providers") return OAUTH_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    if (key === "semantic") return SEMANTIC_DICT;
    return {};
  },
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mock(() => {}), replace: mock(() => {}) }),
}));

// next/link 桩：直接透出 <a href>，便于断言本地化后的跳转地址
mock.module("next/link", () => ({
  default: (props: { href?: string; children?: React.ReactNode }) =>
    React.createElement("a", { href: String(props.href) }, props.children),
}));

export const mockGetLocalizedUrl = mock((path: string, locale: string) => `/${locale}${path}`);
mock.module("intlayer", () => ({ getLocalizedUrl: mockGetLocalizedUrl }));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (value: number) => String(value),
    formatRelativeTime: () => "recent",
  }),
}));

export const mockToastSuccess = mock(() => {});
export const mockToastError = mock(() => {});
mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

// ---------------------------------------------------------------------------
// Server Actions 整模块桩（避免真实数据库连接）
// ---------------------------------------------------------------------------
type ActionResult = { ok: boolean; data?: unknown; error?: { code?: string; message?: string } };

export const mockList = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: [],
}));
export const mockCreate = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
}));
export const mockUpdate = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
}));
export const mockDelete = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
}));

mock.module("@/actions/oauth-providers", () => ({
  adminListOAuthProviders: mockList,
  adminCreateOAuthProvider: mockCreate,
  adminUpdateOAuthProvider: mockUpdate,
  adminDeleteOAuthProvider: mockDelete,
}));

// 必须动态导入：page 依赖上面 mock.module 注册的桩，静态导入会先于桩执行。

const { default: OAuthProviderPage } = await import("./page");

// ---------------------------------------------------------------------------
// 提供方数据桩
// ---------------------------------------------------------------------------
/** 支持角色 + 唯一字段 email/id + 已启用 */
export const PROVIDER_ROLE_CAPABLE = {
  id: "p1",
  providerId: "casdoor",
  name: "Casdoor",
  type: "oidc",
  clientId: "casdoor-client-id",
  clientSecretMasked: "****",
  discoveryUrl: "https://casdoor.example.com/.well-known/openid-configuration",
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  enabled: true,
  sortOrder: 3,
  scopes: ["openid", "profile", "email", "roles"],
  supportsRoles: true,
  roleClaim: "roles",
  defaultLocalRole: null,
  uniqueFields: ["email", "id"],
  duplicatePolicy: "reject",
  createdAt: "2026-07-01T00:00:00.000Z",
};

/** 不支持角色 + OAuth2 手动端点 + 唯一字段空数组（回退 email）+ 已停用 */
export const PROVIDER_NO_ROLES = {
  id: "p2",
  providerId: "google",
  name: "Google",
  type: "oauth2",
  clientId: "google-client-id",
  clientSecretMasked: "****",
  discoveryUrl: null,
  authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: TEST_FIXTURE_1,
  userinfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
  enabled: false,
  sortOrder: 1,
  scopes: ["openid"],
  supportsRoles: false,
  roleClaim: "none",
  defaultLocalRole: "normal-user",
  uniqueFields: [] as string[],
  duplicatePolicy: "reject",
  createdAt: "2026-07-02T00:00:00.000Z",
};

/** v2.2 之前创建的脏数据：无角色源却缺默认本地角色（编辑保存应被拦下） */
export const PROVIDER_MISSING_DEFAULT_ROLE = {
  ...PROVIDER_NO_ROLES,
  id: "p3",
  providerId: "github",
  name: "GitHub",
  defaultLocalRole: "",
};

export const OIDC_DISCOVERY = "https://open.weixin.qq.com/.well-known/openid-configuration";

// ---------------------------------------------------------------------------
// 渲染 / 交互辅助
// ---------------------------------------------------------------------------
export function mount() {
  return renderComponent(React.createElement(OAuthProviderPage));
}

/** 渲染任意元素（组件级测试；页面测试用 mount） */
export function renderElement(element: React.ReactElement) {
  return renderComponent(element);
}

/** 冲刷 effect 内的异步数据加载（load 为 async） */
export async function settle(times = 2) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

/** 挂载并等待列表加载完成 */
export async function mountLoaded(items: unknown[]) {
  mockList.mockResolvedValue({ ok: true, data: items });
  const handle = mount();
  await settle();
  return handle;
}

export function q<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`未找到元素：${selector}`);
  return el;
}

export function dialogContent(): HTMLElement {
  return q<HTMLElement>(document.body, '[data-slot="dialog-content"]');
}

export function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

export function findButton(root: ParentNode, text: string): HTMLElement {
  const btn = Array.from(root.querySelectorAll<HTMLElement>("button")).find((b) =>
    b.textContent?.includes(text),
  );
  if (!btn) throw new Error(`未找到按钮：${text}`);
  return btn;
}

export function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

export function fill(selector: string, value: string) {
  setInputValue(q<HTMLInputElement>(dialogContent(), selector), value);
}

export function rows(container: ParentNode): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>("tbody tr"));
}

/** Radix Select：click 触发器（pointerType 非 mouse 时经 onClick 打开），再点选项 */
export async function selectOption(trigger: Element, optionText: string) {
  clickEl(trigger);
  await settle(1);
  const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find(
    (o) => o.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`未找到下拉选项：${optionText}`);
  act(() => {
    option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle(1);
}

export function comboboxes(): HTMLElement[] {
  return Array.from(dialogContent().querySelectorAll<HTMLElement>('[role="combobox"]'));
}

/** 最近一次 toast 文案（字典节点为 String 对象，取原始字符串比较） */
export function lastToast(t: { mock: { calls: unknown[][] } }): string {
  return String(t.mock.calls.at(-1)?.[0]);
}

// ---------------------------------------------------------------------------
// 4 步向导辅助（步骤指示 / 导航 / Esc）
// ---------------------------------------------------------------------------
/** 当前高亮步骤标题（aria-current="step"） */
export function currentStepTitle(): string {
  const current = dialogContent().querySelector('li[aria-current="step"]');
  if (!current) throw new Error("未找到当前步骤指示");
  return current.textContent ?? "";
}

/** 填写第 1 步（默认 OIDC） */
export function fillBasics(providerId = "wecom", name = "企业微信", discovery = OIDC_DISCOVERY) {
  fill("#provider-id", providerId);
  fill("#provider-name", name);
  fill("#provider-discovery", discovery);
}

/** 第 1 步（填默认 OIDC 基础信息）→ 第 2 步 */
export function goToCredentials() {
  fillBasics();
  clickEl(findButton(dialogContent(), "下一步"));
}

/** 第 2 步（填默认 Client ID）→ 第 3 步 */
export function goToMapping(clientId = "wecom-client") {
  goToCredentials();
  fill("#provider-client-id", clientId);
  clickEl(findButton(dialogContent(), "下一步"));
}

/** 第 3 步（默认映射合法）→ 第 4 步 */
export function goToReview(clientId = "wecom-client") {
  goToMapping(clientId);
  clickEl(findButton(dialogContent(), "下一步"));
}

/** 按标签文案查找复选框 */
export function checkboxByLabel(text: string): HTMLInputElement {
  const label = Array.from(dialogContent().querySelectorAll("label")).find((node) =>
    node.textContent?.includes(text),
  );
  const input = label?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!input) throw new Error(`未找到复选框：${text}`);
  return input;
}

/** Esc 关闭（走 Radix DismissableLayer 的 document keydown） */
export function pressEscape() {
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
}

// ---------------------------------------------------------------------------
// 每个用例前的重置
// ---------------------------------------------------------------------------
export function resetHarness() {
  mockList.mockReset();
  mockCreate.mockReset();
  mockUpdate.mockReset();
  mockDelete.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockGetLocalizedUrl.mockReset();
  mockList.mockResolvedValue({ ok: true, data: [] });
  mockCreate.mockResolvedValue({ ok: true });
  mockUpdate.mockResolvedValue({ ok: true });
  mockDelete.mockResolvedValue({ ok: true });
  mockGetLocalizedUrl.mockImplementation((path: string, locale: string) => `/${locale}${path}`);
}
