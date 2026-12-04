import { createAuthPlugin } from "@better-auth-ui/core";
import {
  adminPlugin as coreAdminPlugin,
  type AdminLocalization,
  type AdminPluginOptions,
} from "@better-auth-ui/core/plugins/admin";

/**
 * 管理端用户管理 UI 插件（官方 `@better-auth-ui` admin 插件包装）。
 *
 * @remarks
 * 官方 admin 插件负责用户列表/详情/封禁/代登录等视图的取数与变更通道；
 * 本项目在 `/admin/users` 另有自研后台，二者共用同一服务端 `admin()` 插件
 * （**不是**第二套权限模型）。本包装件只做三件事：
 *
 * 1. 角色候选固定为角色目录预置值（`normal-user` 为首位 ⇒ 官方
 *    `defaultRole` 默认取首位，与服务端 `admin({ defaultRole: "normal-user" })` 同值）；
 * 2. `impersonationRedirectTo` 显式指向控制台（官方默认无跳转）；
 * 3. 三语文案（`zh-CN` / `zh-HK` 由本地字典深合并官方默认，`en` 回退官方英文）。
 *
 * 自定义角色（DB 角色目录）不进入官方面板的角色下拉——官方面板仅服务
 * 平台内置角色；自定义角色管理走自研后台的角色编辑器（读 `roles` 表）。
 */
export const ADMIN_UI_PLUGIN_ROLES = ["normal-user", "admin", "paid-user"] as const;

/** 代登录结束后的默认落点（`navigate` 会自动补 locale 前缀） */
export const ADMIN_UI_IMPERSONATION_REDIRECT = "/dashboard";

/** 简体中文文案（仅覆盖本项目可见的官方 admin 视图键） */
const zhCNAdminLocalization = {
  accessDenied: "无权访问",
  accessDeniedDescription: "你没有管理用户的权限。",
  accountInformation: "账号信息",
  active: "正常",
  admin: "管理后台",
  banned: "已封禁",
  banDuration: "封禁时长（天）",
  banDurationDescription: "留空表示永久封禁。",
  banExpires: "封禁到期",
  banReason: "封禁原因",
  banUser: "封禁用户",
  cancel: "取消",
  close: "关闭",
  copyUserId: "复制用户 ID",
  created: "创建时间",
  createUser: "创建用户",
  deleteUser: "删除用户",
  dangerZone: "危险操作",
  email: "邮箱",
  emailVerified: "邮箱验证",
  endsWith: "结尾为",
  filterAllStatuses: "全部状态",
  loadUsersError: "无法加载用户",
  loadUsersErrorDescription: "请重试或检查 admin 插件配置。",
  name: "用户名",
  moreActions: "更多操作",
  noUsers: "暂无用户",
  noUsersDescription: "调整搜索条件或创建用户。",
  nextPage: "下一页",
  previousPage: "上一页",
  impersonateUser: "代登录该用户",
  overview: "概览",
  password: "密码",
  profileAndAccess: "资料与权限",
  retry: "重试",
  role: "角色",
  saveChanges: "保存更改",
  saveRole: "保存角色",
  saveUser: "保存用户",
  search: "搜索",
  searchByEmail: "按邮箱搜索",
  searchByName: "按用户名搜索",
  searchContains: "包含",
  searchOperator: "搜索方式",
  sessions: "会话",
  noSessions: "暂无活跃会话",
  revoke: "撤销",
  revokeAllSessions: "撤销全部会话",
  security: "安全",
  setPassword: "设置密码",
  startsWith: "开头为",
  status: "状态",
  stopImpersonating: "结束代登录",
  unbanUser: "解除封禁",
  unknownView: "未知的管理视图",
  unknownViewDescription: "该静态管理路径未注册。",
  userDetails: "用户详情",
  userId: "用户 ID",
  users: "用户",
  usersDescription: "管理用户访问权限、角色与会话。",
  usersPaginationRange: "{{from}}-{{to}} / {{total}}",
} satisfies Partial<AdminLocalization>;

/** 繁体中文文案（仅在字形/用词与简体不同处覆盖） */
const zhHKAdminLocalization: Partial<AdminLocalization> = {
  ...zhCNAdminLocalization,
  accessDenied: "無權存取",
  accessDeniedDescription: "你沒有管理用戶的權限。",
  accountInformation: "帳戶資料",
  active: "正常",
  admin: "管理後台",
  banned: "已封停",
  banDuration: "封停時長（天）",
  banDurationDescription: "留空表示永久封停。",
  banExpires: "封停到期",
  banReason: "封停原因",
  banUser: "封停用戶",
  cancel: "取消",
  close: "關閉",
  copyUserId: "複製用戶 ID",
  created: "建立時間",
  createUser: "建立用戶",
  deleteUser: "刪除用戶",
  dangerZone: "危險操作",
  emailVerified: "郵箱驗證",
  endsWith: "結尾為",
  filterAllStatuses: "全部狀態",
  loadUsersError: "無法載入用戶",
  loadUsersErrorDescription: "請重試或檢查 admin 插件設定。",
  name: "用戶名稱",
  moreActions: "更多操作",
  noUsers: "暫無用戶",
  noUsersDescription: "調整搜尋條件或建立用戶。",
  nextPage: "下一頁",
  previousPage: "上一頁",
  impersonateUser: "代登入該用戶",
  overview: "概覽",
  password: "密碼",
  profileAndAccess: "資料與權限",
  retry: "重試",
  role: "角色",
  saveChanges: "儲存變更",
  saveRole: "儲存角色",
  saveUser: "儲存用戶",
  search: "搜尋",
  searchByEmail: "按郵箱搜尋",
  searchByName: "按用戶名稱搜尋",
  searchOperator: "搜尋方式",
  sessions: "工作階段",
  noSessions: "暫無活躍工作階段",
  revoke: "撤銷",
  revokeAllSessions: "撤銷全部工作階段",
  security: "安全",
  setPassword: "設定密碼",
  startsWith: "開頭為",
  status: "狀態",
  stopImpersonating: "結束代登入",
  unbanUser: "解除封停",
  unknownView: "未知的管理視圖",
  unknownViewDescription: "該靜態管理路徑未註冊。",
  userDetails: "用戶詳情",
  userId: "用戶 ID",
  users: "用戶",
  usersDescription: "管理用戶存取權限、角色與工作階段。",
  usersPaginationRange: "{{from}}-{{to}} / {{total}}",
};

/**
 * 按 locale 返回 admin 插件文案（`en` 返回 undefined ⇒ 官方英文默认）。
 *
 * @param locale - 应用 locale（zh-CN / zh-HK / en）
 * @returns 官方 `AdminLocalization` 的局部覆盖
 */
export function getAdminPluginLocalization(locale: string): Partial<AdminLocalization> | undefined {
  switch (locale) {
    case "zh-CN":
      return zhCNAdminLocalization;
    case "zh-HK":
      return zhHKAdminLocalization;
    default:
      return undefined;
  }
}

/** 包装件入参（官方选项的子集 + 当前 locale） */
export interface AdminUiPluginOptions extends Pick<
  AdminPluginOptions,
  "impersonationRedirectTo" | "showIpAddress"
> {
  /** 当前应用 locale（决定注入的中文文案；en 使用官方默认） */
  locale: string;
  /** 角色候选（默认角色目录预置三角色，首位 `normal-user`） */
  roles?: readonly string[];
}

/**
 * 构建 admin UI 插件实例。
 *
 * @param options - locale / 角色候选 / 代登录落点 / IP 展示
 * @returns `auth-data-provider` 的 `plugins` 数组项
 */
export const adminUiPlugin = createAuthPlugin("admin", (options: AdminUiPluginOptions) => {
  const localization = getAdminPluginLocalization(options.locale);
  return coreAdminPlugin({
    roles: options.roles ?? ADMIN_UI_PLUGIN_ROLES,
    // 单角色模型（与 users.role 单列 + 角色目录一致）：官方默认
    // allowMultipleRoles=true 会让面板把多选角色写成 `admin,normal-user`，
    // 服务端 hasPermission 按逗号拆分仍判为 admin，但本项目自研守卫用
    // `role === "admin"` 严格比较 → 该账号会把自己锁在后台外。
    allowMultipleRoles: false,
    // 会话表展示 IP（管理端已有 IP 列，展示口径与自研后台一致）
    showIpAddress: options.showIpAddress ?? true,
    impersonationRedirectTo: options.impersonationRedirectTo ?? ADMIN_UI_IMPERSONATION_REDIRECT,
    ...(localization ? { localization } : {}),
  });
});
