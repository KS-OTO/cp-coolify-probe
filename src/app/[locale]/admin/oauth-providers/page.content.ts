import { t, type Dictionary } from "intlayer";

/**
 * OAuth 提供方管理页字典（admin-oauth-providers）。
 *
 * 覆盖列表列名、Alert 提示、新增/编辑抽屉表单的全部字段与消息文案。
 */
const adminOAuthProvidersContent = {
  key: "admin-oauth-providers",
  content: {
    title: t({
      "zh-CN": "外部 OAuth 认证管理",
      "zh-HK": "外部 OAuth 認證管理",
      en: "OAuth Providers",
    }),
    alertInfo: t({
      "zh-CN":
        "新增或启用 OAuth 提供方后，需重启应用（重新部署）才能用于实际登录；登录页按钮会即时展示。",
      "zh-HK":
        "新增或啟用 OAuth 提供方後，需重啟應用程式（重新部署）才能用於實際登入；登入頁按鈕會即時展示。",
      en: "After adding or enabling an OAuth provider, restart the app (redeploy) for it to be used for real logins; the login page button updates immediately.",
    }),
    colName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    colProviderId: t({ "zh-CN": "Provider ID", "zh-HK": "Provider ID", en: "Provider ID" }),
    colType: t({ "zh-CN": "类型", "zh-HK": "類型", en: "Type" }),
    colClientId: t({ "zh-CN": "Client ID", "zh-HK": "Client ID", en: "Client ID" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    colSortOrder: t({ "zh-CN": "排序", "zh-HK": "排序", en: "Order" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    statusEnabled: t({ "zh-CN": "启用", "zh-HK": "啟用", en: "Enabled" }),
    statusDisabled: t({ "zh-CN": "禁用", "zh-HK": "停用", en: "Disabled" }),
    actionEdit: t({ "zh-CN": "编辑", "zh-HK": "編輯", en: "Edit" }),
    actionDelete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    actionRoleRules: t({ "zh-CN": "角色规则", "zh-HK": "角色規則", en: "Role Rules" }),
    confirmDelete: t({
      "zh-CN": "确定删除此 OAuth 提供方？",
      "zh-HK": "確定刪除此 OAuth 提供方？",
      en: "Delete this OAuth provider?",
    }),
    msgDeleted: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    msgDeleteFailed: t({ "zh-CN": "删除失败", "zh-HK": "刪除失敗", en: "Delete failed" }),
    newProvider: t({
      "zh-CN": "新增 OAuth 提供方",
      "zh-HK": "新增 OAuth 提供方",
      en: "New OAuth Provider",
    }),
    drawerEditTitle: t({
      "zh-CN": "编辑 OAuth 提供方",
      "zh-HK": "編輯 OAuth 提供方",
      en: "Edit OAuth Provider",
    }),
    drawerNewTitle: t({
      "zh-CN": "新增 OAuth 提供方",
      "zh-HK": "新增 OAuth 提供方",
      en: "New OAuth Provider",
    }),
    stepsLabel: t({ "zh-CN": "配置步骤", "zh-HK": "設定步驟", en: "Setup steps" }),
    stepBasic: t({ "zh-CN": "基础信息", "zh-HK": "基本資料", en: "Basics" }),
    stepCredentials: t({ "zh-CN": "凭据", "zh-HK": "憑證", en: "Credentials" }),
    stepMapping: t({ "zh-CN": "范围与映射", "zh-HK": "範圍與映射", en: "Scopes & Mapping" }),
    stepReview: t({ "zh-CN": "确认", "zh-HK": "確認", en: "Review" }),
    next: t({ "zh-CN": "下一步", "zh-HK": "下一步", en: "Next" }),
    back: t({ "zh-CN": "上一步", "zh-HK": "上一步", en: "Back" }),
    submit: t({ "zh-CN": "提交", "zh-HK": "提交", en: "Submit" }),
    reviewHint: t({
      "zh-CN": "请核对以下配置，提交后立即生效。",
      "zh-HK": "請核對以下設定，提交後立即生效。",
      en: "Review the configuration below. Changes take effect once submitted.",
    }),
    reviewNone: t({ "zh-CN": "未设置", "zh-HK": "未設定", en: "Not set" }),
    reviewSecretUnchanged: t({
      "zh-CN": "保持不变（未重新填写）",
      "zh-HK": "保持不變（未重新填寫）",
      en: "Unchanged (left blank)",
    }),
    reviewSecretWillUpdate: t({
      "zh-CN": "将替换为新密钥",
      "zh-HK": "將替換為新密鑰",
      en: "Will be replaced with a new secret",
    }),
    reviewSecretProvided: t({
      "zh-CN": "已填写",
      "zh-HK": "已填寫",
      en: "Provided",
    }),
    reviewSecretEmpty: t({ "zh-CN": "未填写", "zh-HK": "未填寫", en: "Not provided" }),
    credentialsHint: t({
      "zh-CN": "密钥仅用于后端换取令牌，保存后不再回显。",
      "zh-HK": "密鑰僅用於後端換取權杖，儲存後不再回顯。",
      en: "The secret is only used server-side to exchange tokens and is never shown again.",
    }),
    scopesHint: t({
      "zh-CN": "勾选常用 scope，或输入自定义 scope 后添加。",
      "zh-HK": "勾選常用 scope，或輸入自訂 scope 後加入。",
      en: "Pick common scopes, or add a custom scope by typing it.",
    }),
    customScopePlaceholder: t({
      "zh-CN": "自定义 scope（如 groups）",
      "zh-HK": "自訂 scope（如 groups）",
      en: "Custom scope (e.g. groups)",
    }),
    addScope: t({ "zh-CN": "添加", "zh-HK": "加入", en: "Add" }),
    removeScope: t({ "zh-CN": "移除 scope", "zh-HK": "移除 scope", en: "Remove scope" }),
    unsavedTitle: t({
      "zh-CN": "放弃未保存的修改？",
      "zh-HK": "放棄未儲存的修改？",
      en: "Discard unsaved changes?",
    }),
    unsavedDescription: t({
      "zh-CN": "当前配置尚未提交，关闭后修改将丢失。",
      "zh-HK": "目前設定尚未提交，關閉後修改將遺失。",
      en: "The configuration has not been submitted. Closing now loses your changes.",
    }),
    discardChanges: t({ "zh-CN": "放弃修改", "zh-HK": "放棄修改", en: "Discard" }),
    msgUpdated: t({ "zh-CN": "已更新", "zh-HK": "已更新", en: "Updated" }),
    msgCreated: t({ "zh-CN": "已创建", "zh-HK": "已建立", en: "Created" }),
    msgSaveFailed: t({ "zh-CN": "保存失败", "zh-HK": "儲存失敗", en: "Save failed" }),
    formProviderId: t({ "zh-CN": "Provider ID", "zh-HK": "Provider ID", en: "Provider ID" }),
    providerIdPlaceholder: t({
      "zh-CN": "如 google, github",
      "zh-HK": "如 google, github",
      en: "e.g. google, github",
    }),
    formName: t({ "zh-CN": "显示名称", "zh-HK": "顯示名稱", en: "Display Name" }),
    namePlaceholder: t({ "zh-CN": "如 Google", "zh-HK": "如 Google", en: "e.g. Google" }),
    formType: t({ "zh-CN": "类型", "zh-HK": "類型", en: "Type" }),
    typeOidc: t({
      "zh-CN": "OIDC（自动发现）",
      "zh-HK": "OIDC（自動探索）",
      en: "OIDC (Auto Discovery)",
    }),
    typeOauth2: t({
      "zh-CN": "OAuth2（手动配置）",
      "zh-HK": "OAuth2（手動配置）",
      en: "OAuth2 (Manual Config)",
    }),
    formClientId: t({ "zh-CN": "Client ID", "zh-HK": "Client ID", en: "Client ID" }),
    formClientSecret: t({
      "zh-CN": "Client Secret",
      "zh-HK": "Client Secret",
      en: "Client Secret",
    }),
    formDiscoveryUrl: t({
      "zh-CN": "Discovery URL",
      "zh-HK": "Discovery URL",
      en: "Discovery URL",
    }),
    formAuthorizationUrl: t({
      "zh-CN": "Authorization URL",
      "zh-HK": "Authorization URL",
      en: "Authorization URL",
    }),
    formTokenUrl: t({ "zh-CN": "Token URL", "zh-HK": "Token URL", en: "Token URL" }),
    formUserinfoUrl: t({ "zh-CN": "UserInfo URL", "zh-HK": "UserInfo URL", en: "UserInfo URL" }),
    formEnabled: t({ "zh-CN": "启用", "zh-HK": "啟用", en: "Enabled" }),
    formSortOrder: t({ "zh-CN": "排序权重", "zh-HK": "排序權重", en: "Sort Weight" }),
    formSupportsRoles: t({
      "zh-CN": "该认证源是否支持角色",
      "zh-HK": "該認證源是否支援角色",
      en: "Does this provider support roles?",
    }),
    formRoleClaim: t({
      "zh-CN": "外部角色来源",
      "zh-HK": "外部角色來源",
      en: "External role source",
    }),
    roleClaimRoles: t({
      "zh-CN": "roles（OIDC roles claim，标准）",
      "zh-HK": "roles（OIDC roles claim，標準）",
      en: "roles (OIDC roles claim, standard)",
    }),
    roleClaimType: t({
      "zh-CN": "type（外部用户类型）",
      "zh-HK": "type（外部用戶類型）",
      en: "type (external user type)",
    }),
    roleClaimNone: t({
      "zh-CN": "none（无角色，需配置默认角色）",
      "zh-HK": "none（無角色，需設定預設角色）",
      en: "none (no roles, requires a default role)",
    }),
    roleClaimHint: t({
      "zh-CN":
        "Casdoor 已废止；角色型 OIDC 源需在 scopes 包含 roles（openid profile email roles）后，OIDC userinfo 才会返回 roles claim（role-app-*），并与角色规则匹配；roles 为空时无规则将拒绝登录（fail-closed）",
      "zh-HK":
        "Casdoor 已废止；角色型 OIDC 源需在 scopes 包含 roles（openid profile email roles）後，OIDC userinfo 才會返回 roles claim（role-app-*），並與角色規則匹配；roles 為空時無規則將拒絕登入（fail-closed）",
      en: "Casdoor is retired; role-capable OIDC sources must include roles in scopes (openid profile email roles) so OIDC userinfo returns the roles claim (role-app-*), which matches role rules; empty roles without a matching rule denies login (fail-closed)",
    }),
    supportsRolesHint: t({
      "zh-CN":
        "支持角色的源（如企业 OIDC）需配置角色规则后才可登录；不支持角色的源（如 Google）需设置默认角色",
      "zh-HK":
        "支援角色的源（如企業 OIDC）需設定角色規則後才可登入；不支援角色的源（如 Google）需設定預設角色",
      en: "Role-capable providers (e.g. enterprise OIDC) require role rules before sign-in; providers without roles (e.g. Google) need a default role",
    }),
    supportsRolesRuleHint: t({
      "zh-CN": "启用后需在「角色规则」中配置外部角色映射，未配置的角色默认拒绝登录",
      "zh-HK": "啟用後需在「角色規則」中設定外部角色映射，未設定的角色預設拒絕登入",
      en: 'Configure role mappings under "Role rules"; unmapped roles are denied by default',
    }),
    formDefaultLocalRole: t({
      "zh-CN": "登录默认角色",
      "zh-HK": "登入預設角色",
      en: "Default role",
    }),
    formDefaultLocalRoleRequired: t({
      "zh-CN": "请选择登录默认角色",
      "zh-HK": "請選擇登入預設角色",
      en: "Please select a default role",
    }),
    defaultLocalRoleHint: t({
      "zh-CN": "该源登录用户将默认获得此本地角色（如需 admin 请谨慎）",
      "zh-HK": "該源登入用戶將預設獲得此本地角色（如需 admin 請謹慎）",
      en: "Users signing in via this provider get this role by default (admin requires caution)",
    }),
    optionRoleNormalUser: t({
      "zh-CN": "普通用户 (normal-user)",
      "zh-HK": "普通用戶 (normal-user)",
      en: "Regular User (normal-user)",
    }),
    optionRolePaidUser: t({
      "zh-CN": "付费用户 (paid-user)",
      "zh-HK": "付費用戶 (paid-user)",
      en: "Paid User (paid-user)",
    }),
    formScopes: t({
      "zh-CN": "Scope 范围",
      "zh-HK": "Scope 範圍",
      en: "Scopes",
    }),
    formUniqueFields: t({
      "zh-CN": "全局唯一字段",
      "zh-HK": "全域唯一欄位",
      en: "Unique fields",
    }),
    formUniqueFieldsRequired: t({
      "zh-CN": "至少选择一个唯一字段",
      "zh-HK": "至少選擇一個唯一欄位",
      en: "Select at least one unique field",
    }),
    uniqueFieldsHint: t({
      "zh-CN": "该源的这些字段与已有账号重复时将拒绝登录（防账号混淆）",
      "zh-HK": "該源的這些欄位與已有帳號重複時將拒絕登入（防帳號混淆）",
      en: "Sign-in is rejected when these fields match an existing account (prevents account confusion)",
    }),
    uniqueFieldEmail: t({ "zh-CN": "邮箱", "zh-HK": "電郵", en: "Email" }),
    uniqueFieldId: t({ "zh-CN": "第三方 ID", "zh-HK": "第三方 ID", en: "Provider ID" }),
    urlPlaceholder: t({ "zh-CN": "https://...", "zh-HK": "https://...", en: "https://..." }),
  },
} satisfies Dictionary;

export default adminOAuthProvidersContent;
