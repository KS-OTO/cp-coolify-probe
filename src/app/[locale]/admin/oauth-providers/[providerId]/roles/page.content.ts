import { t, type Dictionary } from "intlayer";

/**
 * admin-oauth-role-rules 字典（OAuth 角色规则页，三语）。
 */
const adminOAuthRoleRulesContent = {
  key: "admin-oauth-role-rules",
  content: {
    title: t({ "zh-CN": "OAuth 角色规则", "zh-HK": "OAuth 角色規則", en: "OAuth Role Rules" }),
    subtitle: t({
      "zh-CN": "认证源：{providerId}",
      "zh-HK": "認證源：{providerId}",
      en: "Provider: {providerId}",
    }),
    newRule: t({ "zh-CN": "新增规则", "zh-HK": "新增規則", en: "New Rule" }),
    syncRoles: t({ "zh-CN": "同步角色", "zh-HK": "同步角色", en: "Sync Roles" }),
    syncDiscovered: t({
      "zh-CN": "已发现的外部角色：",
      "zh-HK": "已發現的外部角色：",
      en: "Discovered external roles:",
    }),
    syncEmpty: t({
      "zh-CN": "暂无（尚未有该源用户登录）",
      "zh-HK": "暫無（尚未有該源用戶登入）",
      en: "None yet (no users have signed in via this provider)",
    }),
    syncHint: t({
      "zh-CN": "红色标记为未配置规则的角色（默认拒绝登录）；同步仅展示清单，需手动配置规则",
      "zh-HK": "紅色標記為未設定規則的角色（預設拒絕登入）；同步僅展示清單，需手動設定規則",
      en: "Red badges are roles without rules (denied by default); sync only lists roles, rules must be configured manually",
    }),
    syncUnconfiguredHint: t({
      "zh-CN": "存在未配置规则的角色，默认拒绝其登录",
      "zh-HK": "存在未設定規則的角色，預設拒絕其登入",
      en: "Some roles have no rules and are denied by default",
    }),
    msgSyncFailed: t({ "zh-CN": "同步失败", "zh-HK": "同步失敗", en: "Sync failed" }),
    emptyHint: t({
      "zh-CN": "尚未配置角色规则。未配置规则的外部角色默认拒绝登录，请新增规则或先同步角色。",
      "zh-HK": "尚未設定角色規則。未設定規則的外部角色預設拒絕登入，請新增規則或先同步角色。",
      en: "No role rules yet. Unmapped external roles are denied by default — add rules or sync roles first.",
    }),
    notSupportedHint: t({
      "zh-CN": "该认证源未声明支持角色（supports_roles=false），登录使用默认角色，无需配置规则。",
      "zh-HK": "該認證源未聲明支援角色（supports_roles=false），登入使用預設角色，無需設定規則。",
      en: "This provider does not support roles (supports_roles=false); sign-in uses the default role, no rules needed.",
    }),
    colExternalRole: t({
      "zh-CN": "外部角色",
      "zh-HK": "外部角色",
      en: "External Role",
    }),
    colAccess: t({ "zh-CN": "准入", "zh-HK": "准入", en: "Access" }),
    colMappedRole: t({ "zh-CN": "映射本地角色", "zh-HK": "映射本地角色", en: "Mapped Role" }),
    colUpdatedAt: t({ "zh-CN": "更新时间", "zh-HK": "更新時間", en: "Updated At" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    accessAllowed: t({ "zh-CN": "允许登录", "zh-HK": "允許登入", en: "Allowed" }),
    accessDenied: t({ "zh-CN": "拒绝登录", "zh-HK": "拒絕登入", en: "Denied" }),
    actionEdit: t({ "zh-CN": "编辑", "zh-HK": "編輯", en: "Edit" }),
    actionDelete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    drawerNewTitle: t({ "zh-CN": "新增角色规则", "zh-HK": "新增角色規則", en: "New Role Rule" }),
    drawerEditTitle: t({ "zh-CN": "编辑角色规则", "zh-HK": "編輯角色規則", en: "Edit Role Rule" }),
    formExternalRole: t({
      "zh-CN": "外部角色名",
      "zh-HK": "外部角色名",
      en: "External Role",
    }),
    formExternalRoleRequired: t({
      "zh-CN": "请输入外部角色名",
      "zh-HK": "請輸入外部角色名",
      en: "External role name is required",
    }),
    formAccess: t({ "zh-CN": "准入策略", "zh-HK": "准入策略", en: "Access Policy" }),
    formMappedRole: t({
      "zh-CN": "映射本地角色",
      "zh-HK": "映射本地角色",
      en: "Mapped Local Role",
    }),
    save: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    msgCreated: t({ "zh-CN": "规则已创建", "zh-HK": "規則已建立", en: "Rule created" }),
    msgUpdated: t({ "zh-CN": "规则已更新", "zh-HK": "規則已更新", en: "Rule updated" }),
    msgDeleted: t({ "zh-CN": "规则已删除", "zh-HK": "規則已刪除", en: "Rule deleted" }),
    msgSaveFailed: t({ "zh-CN": "保存失败", "zh-HK": "儲存失敗", en: "Save failed" }),
    msgDeleteFailed: t({ "zh-CN": "删除失败", "zh-HK": "刪除失敗", en: "Delete failed" }),
    confirmDelete: t({
      "zh-CN": "确认删除该角色规则？",
      "zh-HK": "確認刪除該角色規則？",
      en: "Delete this role rule?",
    }),
  },
} satisfies Dictionary;

export default adminOAuthRoleRulesContent;
