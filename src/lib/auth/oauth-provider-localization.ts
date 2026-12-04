/**
 * OAuth Provider UI 插件文案（zh-CN / zh-HK）。
 *
 * key 与官方 `OAuthProviderLocalization` 对齐，仅提供本项目已启用视图所需
 * 子集（官方深合并，未覆盖 key 回退英文默认）。`en` 返回 undefined。
 */

/** 简体中文文案 */
const zhCNOAuthProviderLocalization = {
  authorize: "授权 {{client}}",
  authorizationDescription: "{{client}} 请求访问你的账户。",
  authorizationRequest: "请求访问你的账户",
  redirectTo: "授权后将跳转至",
  applicationInformation: "应用名称与图标由其开发者提供。仅授权你信任的应用。",
  requestedPermissions: "这将允许 {{client}}：",
  signedInAs: "当前登录：",
  allow: "授权",
  cancel: "取消",
  privacyPolicy: "隐私政策",
  termsOfService: "服务条款",
  invalidRequest: "无效的授权请求",
  invalidRequestDescription: "该授权请求缺少必要信息或已失效。",
  application: "应用",
  selectAccount: "选择账户",
  selectAccountDescription: "选择要用于 {{client}} 的账户。",
  currentAccount: "当前",
  continue: "继续",
  noAccounts: "暂无可用账户",
  noAccountsDescription: "登录后继续前往 {{client}}。",
  accountCreated: "账户已创建",
  continuing: "正在返回 {{client}}。",
  continueFailed: "账户已就绪，但无法返回 {{client}}。",
  tryAgain: "重试",
  connectedApplications: "已授权应用",
  noConnectedApplications: "暂无已授权应用",
  connectedApplicationsDescription: "你授权的应用将显示在这里。",
  lastAuthorized: "最近授权",
  removeAuthorization: "移除授权",
  removeAuthorizationTitle: "移除授权？",
  removeAuthorizationDescription:
    "该应用需要重新获得你的批准才能获取新访问权限。已签发的令牌可能在到期前仍然有效。",
  remove: "移除",
  permissions: "权限",
  oauthClients: "OAuth 客户端",
  oauthClientsDescription: "创建和管理可请求访问账户的应用。",
  noOAuthClients: "暂无 OAuth 客户端",
  noOAuthClientsDescription: "应用准备好使用 OAuth 后创建客户端。",
  createClient: "创建客户端",
  editClient: "编辑客户端",
  clientName: "客户端名称",
  applicationType: "应用类型",
  webApplication: "Web",
  nativeApplication: "原生",
  redirectUrls: "回调地址",
  redirectUrlsDescription: "每行一个 URL。",
  invalidUrl: "请输入有效的绝对 URL。",
  applicationUrl: "应用地址",
  logoUrl: "Logo 地址",
  scopes: "Scope",
  saveChanges: "保存更改",
  clientId: "Client ID",
  clientSecret: "Client Secret",
  clientSecretWarning: "请立即复制密钥，关闭后将不再显示。",
  rotateSecret: "轮换密钥",
  rotateSecretTitle: "轮换客户端密钥？",
  rotateSecretDescription: "当前密钥将立即失效。",
  deleteClient: "删除客户端",
  deleteClientTitle: "删除 OAuth 客户端？",
  deleteClientDescription: "将永久删除客户端并停止新的授权请求。",
  disableClient: "停用客户端",
  enableClient: "启用客户端",
  noClients: "暂无客户端",
  selectScopes: "选择 Scope",
} as const;

/** 香港繁体文案（与简体同义的键做字形转换） */
const zhHKOAuthProviderLocalization: Record<string, string> = {
  ...zhCNOAuthProviderLocalization,
  authorize: "授權 {{client}}",
  authorizationDescription: "{{client}} 請求存取你的帳戶。",
  authorizationRequest: "請求存取你的帳戶",
  redirectTo: "授權後將跳轉至",
  applicationInformation: "應用名稱與圖示由其開發者提供。僅授權你信任的應用。",
  requestedPermissions: "這將允許 {{client}}：",
  signedInAs: "目前登入：",
  allow: "授權",
  cancel: "取消",
  privacyPolicy: "私隱政策",
  termsOfService: "服務條款",
  invalidRequest: "無效的授權請求",
  invalidRequestDescription: "該授權請求缺少必要資料或已失效。",
  application: "應用",
  selectAccount: "選擇帳戶",
  selectAccountDescription: "選擇要用於 {{client}} 的帳戶。",
  currentAccount: "目前",
  continue: "繼續",
  noAccounts: "暫無可用帳戶",
  noAccountsDescription: "登入後繼續前往 {{client}}。",
  accountCreated: "帳戶已建立",
  continuing: "正在返回 {{client}}。",
  continueFailed: "帳戶已就緒，但無法返回 {{client}}。",
  tryAgain: "重試",
  connectedApplications: "已授權應用",
  noConnectedApplications: "暫無已授權應用",
  connectedApplicationsDescription: "你授權的應用將顯示在這裡。",
  lastAuthorized: "最近授權",
  removeAuthorization: "移除授權",
  removeAuthorizationTitle: "移除授權？",
  removeAuthorizationDescription:
    "該應用需要重新獲得你的批准才能取得新存取權限。已簽發的權杖可能在到期前仍然有效。",
  remove: "移除",
  permissions: "權限",
  oauthClients: "OAuth 用戶端",
  oauthClientsDescription: "建立和管理可请求访问帳戶的應用。",
  noOAuthClients: "暂无 OAuth 用戶端",
  noOAuthClientsDescription: "應用准备好使用 OAuth 后建立用戶端。",
  createClient: "建立用戶端",
  editClient: "编辑用戶端",
  clientName: "用戶端名称",
  applicationType: "應用类型",
  webApplication: "Web",
  nativeApplication: "原生",
  redirectUrls: "回调位址",
  redirectUrlsDescription: "每行一个 URL。",
  invalidUrl: "请输入有效的绝对 URL。",
  applicationUrl: "應用位址",
  logoUrl: "Logo 位址",
  scopes: "Scope",
  saveChanges: "保存更改",
  clientId: "Client ID",
  clientSecret: "Client Secret",
  clientSecretWarning: "请立即复制金鑰，关闭后将不再显示。",
  rotateSecret: "轮换金鑰",
  rotateSecretTitle: "轮换用戶端金鑰？",
  rotateSecretDescription: "目前金鑰将立即失效。",
  deleteClient: "刪除用戶端",
  deleteClientTitle: "刪除 OAuth 用戶端？",
  deleteClientDescription: "将永久刪除用戶端并停止新的授权请求。",
  disableClient: "停用用戶端",
  enableClient: "啟用用戶端",
  noClients: "暂无用戶端",
  selectScopes: "选择 Scope",
};

/**
 * 按 locale 返回 OAuth Provider 文案。
 *
 * @param locale - 应用 locale
 * @returns 部分文案表（en 返回 undefined，使用官方英文默认）
 */
export function getOAuthProviderLocalization(locale: string): Record<string, string> | undefined {
  switch (locale) {
    case "zh-CN":
      return zhCNOAuthProviderLocalization;
    case "zh-HK":
      return zhHKOAuthProviderLocalization;
    default:
      return undefined;
  }
}
