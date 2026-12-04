/**
 * better-auth-ui 插件文案（三语）。
 *
 * 官方 `auth`/`settings` 段文案见 ./localization.ts；插件（organization /
 * magicLink / multiSession / deleteUser / theme / apiKey / twoFactor /
 * lastLoginMethod）各自维护独立 localization 组，由 AuthDataProvider 注入对应插件工厂。
 *
 * @remarks 官方合并策略为深合并（传入部分 key 即可），`en` 不提供（官方默认英文）。
 */

import { zhCNSso } from "@/lib/auth/sso-localization";

/** better-auth-ui 插件 localization 集合（仅包含本项目启用的插件） */
export interface PluginLocalization {
  organization?: Record<string, string>;
  magicLink?: Record<string, string>;
  multiSession?: Record<string, string>;
  deleteUser?: Record<string, string>;
  theme?: Record<string, string>;
  apiKey?: Record<string, string>;
  twoFactor?: Record<string, string>;
  /** 最近登录方式插件（A-60：key 对齐官方 lastLoginMethodLocalization） */
  lastLoginMethod?: Record<string, string>;
  passkey?: Record<string, string>;
  /** 邮件验证码插件（emailOTP；key 对齐官方 emailOtpLocalization） */
  emailOtp?: Record<string, string>;
  sso?: Record<string, string>;
  phoneNumber?: Record<string, string>;
}

const zhCNOrganization = {
  accept: "接受",
  acceptInvitationTitle: "组织邀请",
  acceptInvitationDescription: "你受邀以 {{role}} 身份加入 {{organization}}。",
  accepted: "已接受",
  actions: "操作",
  admin: "管理员",
  all: "全部",
  canceled: "已取消",
  cancelInvitation: "取消邀请",
  changeLogo: "更换 Logo",
  changeMemberRole: "更改成员角色",
  changeMemberRoleDescription: "选择该成员在组织内拥有的角色。",
  clear: "清除",
  createOrganization: "创建组织",
  deleteLogo: "删除 Logo",
  deleteOrganization: "删除组织",
  deleteOrganizationDescription: "永久删除该组织及其全部数据。所有成员将失去访问权限，且不可恢复。",
  invitations: "邀请",
  invitationResent: "邀请已重发",
  invitationUnavailable: "邀请不可用",
  invitationUnavailableDescription: "该邀请无效、已过期或已被处理。",
  invitedAt: "邀请时间",
  inviteMember: "邀请成员",
  inviteMemberSuccess: "邀请已发送",
  inviteMemberDescription: "我们会向对方发送加入链接。请选择其接受后的角色。",
  leftOrganization: "已退出组织",
  leaveOrganization: "退出组织",
  leaveOrganizationDescription: "退出后将失去该组织数据与资源的访问权限，需重新受邀才能加入。",
  logo: "Logo",
  logoChangedSuccess: "Logo 已更新",
  logoDeletedSuccess: "Logo 已删除",
  manage: "管理",
  member: "成员",
  memberRemoved: "成员已移除",
  memberRoleUpdated: "成员角色已更新",
  members: "成员",
  people: "成员",
  name: "名称",
  namePlaceholder: "输入组织名称",
  noInvitations: "暂无邀请",
  noOrganizations: "暂无组织",
  organization: "组织",
  organizationDeleted: "组织已删除",
  organizationInvitationsEmptyDescription: "邀请团队成员加入该组织。",
  organizations: "组织",
  organizationsDescription: "创建组织以协作并管理共享访问权限。",
  organizationProfile: "组织资料",
  organizationUpdatedSuccess: "组织已更新",
  owner: "所有者",
  pending: "待处理",
  nextPage: "下一页",
  firstPage: "第一页",
  lastPage: "最后一页",
  pageOf: "第 {{page}} / {{pages}} 页",
  rowsPerPage: "每页行数",
  columns: "列",
  selectedCount: "已选 {{count}} 项",
  selectRow: "选择行",
  selectAllRows: "选择本页全部行",
  cancelSelectedInvitations: "取消所选邀请",
  cancelSelectedInvitationsDescription: "取消选中的待处理邀请？",
  invitationsCanceled: "已取消 {{count}} 个邀请",
  removeSelectedMembers: "移除所选成员",
  removeSelectedMembersDescription: "将所选成员移出组织？他们将立即失去访问权限。",
  membersRemoved: "已移除 {{count}} 名成员",
  deleteSelectedRoles: "删除所选角色",
  deleteSelectedRolesDescription: "删除所选角色？已分配给成员的角色不可删除。",
  rolesDeleted: "已删除 {{count}} 个角色",
  personalAccount: "个人账户",
  previousPage: "上一页",
  rejected: "已拒绝",
  paginationRange: "{{from}}–{{to}} / {{total}}",
  return: "返回",
  rejectInvitation: "拒绝邀请",
  removeMember: "移除成员",
  removeMemberWarning: "确定将该成员移出组织？其访问权限将立即失效。",
  resendInvitation: "重发邀请",
  role: "角色",
  search: "搜索…",
  selectAtLeastOneRole: "至少选择一个角色",
  selectRoles: "选择角色",
  slug: "标识",
  slugPlaceholder: "organization-slug",
  status: "状态",
  uploadLogo: "上传 Logo",
  userInvitationsEmptyDescription: "加入组织的邀请会显示在这里。",
  verifyEmailToViewInvitations: "验证邮箱后查看邀请",
  verifyEmailToViewInvitationsDescription: "为保障安全，需先验证邮箱地址。",
  teams: "团队",
  team: "团队",
  teamsDescription: "将成员组织为团队以管理更细粒度的访问。",
  selectTeam: "选择团队",
  allTeams: "全部团队",
  selectMember: "选择成员",
  createTeam: "创建团队",
  renameTeam: "重命名团队",
  deleteTeam: "删除团队",
  deleteTeamDescription: "删除该团队？成员将失去团队级访问权限。",
  noTeams: "暂无团队",
  noTeamsDescription: "创建团队以组织成员。",
  teamMembers: "团队成员",
  addTeamMember: "添加团队成员",
  removeTeamMember: "移除团队成员",
  teamCreated: "团队已创建",
  teamUpdated: "团队已更新",
  teamDeleted: "团队已删除",
  teamLimitReached: "团队数量已达上限",
  teamMemberLimitReached: "团队成员数量已达上限",
  lastTeamRemovalDisabled: "不可删除最后一个团队",
  activeTeamRemovalDisabled: "不可删除当前团队",
  onlyOwnerActionDisabled: "仅所有者可执行此操作",
  limitReached: "已达上限",
  organizationLimitReached: "组织数量已达上限",
  membershipLimitReached: "成员数量已达上限",
  invitationLimitReached: "邀请数量已达上限",
  roles: "角色",
  rolesDescription: "定义组织内的角色与权限。",
  createRole: "创建角色",
  editRole: "编辑角色",
  deleteRole: "删除角色",
  deleteRoleDescription: "删除该角色？",
  roleName: "角色名称",
  permissions: "权限",
  permissionsLimitedDescription: "当前权限受服务端策略限制。",
  noRoles: "暂无角色",
  noRolesDescription: "创建自定义角色以细化权限。",
  roleCreated: "角色已创建",
  roleUpdated: "角色已更新",
  roleDeleted: "角色已删除",
  roleInUse: "角色正在使用中",
  roleNamePlaceholder: "输入角色名称",
};

const zhCNMagicLink = {
  magicLink: "邮件登录",
  sendMagicLink: "发送登录链接",
  magicLinkSent: "请查收邮件中的登录链接",
  magicLinkSentTo: "登录链接已发送至 {{email}}",
};

const zhCNMultiSession = {
  switchAccount: "切换账户",
  addAccount: "添加账户",
  manageAccounts: "管理账户",
  manageAccountsDescription: "切换或移除当前浏览器中登录的账户。",
};

const zhCNDeleteUser = {
  deleteAccount: "删除账户",
  deleteAccountDescription: "永久删除账户及其数据。此操作不可恢复。",
  deleteUserVerificationSent: "删除确认邮件已发送，请查收后完成验证",
  deleteUserSuccess: "账户已删除",
};

const zhCNTheme = {
  appearance: "外观",
  theme: "主题",
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
};

const zhCNApiKey = {
  apiKey: "API Key",
  apiKeys: "API Keys",
  apiKeysDescription: "以程序方式访问接口的凭证。",
  createApiKey: "创建 API Key",
  noApiKeys: "暂无 API Key",
  name: "名称",
  expiration: "有效期",
  day: "天",
  days: "天",
  never: "永不过期",
  created: "创建时间",
  expires: "过期时间",
  neverExpires: "永不过期",
  newApiKey: "新 API Key",
  newApiKeyWarning: "请立即复制并妥善保管，关闭后将无法再次查看。",
  deleteApiKey: "删除 API Key",
  deleteApiKeyWarning: "删除后使用该 Key 的请求将立即失败，且不可恢复。",
  dismissNewKey: "我已保存",
  editApiKey: "编辑 API Key",
  configuration: "配置",
  enabled: "启用",
  disabled: "停用",
  requests: "请求数",
  remaining: "剩余",
  lastRequest: "最近使用",
  neverRequested: "从未使用",
  sortBy: "排序",
  newest: "最新",
  oldest: "最早",
  nameAscending: "名称升序",
  nameDescending: "名称降序",
  previousPage: "上一页",
  nextPage: "下一页",
};

const zhCNTwoFactor = {
  twoFactor: "两步验证",
  twoFactorDescription: "登录时额外验证一步，显著降低账号被盗风险。",
  enableTwoFactor: "启用两步验证",
  disableTwoFactor: "停用两步验证",
  twoFactorEnabled: "两步验证已启用",
  twoFactorDisabled: "两步验证已停用",
  passwordConfirmation: "请输入当前密码以继续",
  chooseEnrollmentMethod: "选择验证方式",
  authenticatorApp: "身份验证器",
  authenticatorAppDescription: "使用验证器 App 生成动态验证码。",
  deliveredCode: "邮件验证码",
  deliveredCodeDescription: "将验证码发送到你的邮箱。",
  scanQrCode: "扫描二维码",
  setupKey: "设置密钥",
  setupKeyCopied: "设置密钥已复制",
  setupKeyCopyFailed: "设置密钥复制失败",
  authenticatorCode: "验证器验证码",
  authenticatorCodeDescription: "输入验证器 App 中的 6 位验证码。",
  emailedCode: "邮件验证码",
  emailedCodeDescription: "输入发送到邮箱的验证码。",
  sendEmailCode: "发送验证码",
  backupCode: "备用码",
  backupCodeDescription: "输入一个未使用的备用码。",
  backupCodes: "备用码",
  backupCodesForWebsite: "本站备用码",
  backupCodesDescription: "每个备用码只能使用一次，请妥善保存。",
  backupCodesCopied: "备用码已复制",
  backupCodesCopyFailed: "备用码复制失败",
  downloadBackupCodes: "下载备用码",
  printBackupCodes: "打印备用码",
  regenerateBackupCodes: "重新生成备用码",
  backupCodesRegenerated: "备用码已重新生成",
  useAuthenticator: "使用身份验证器",
  useEmailedCode: "使用邮件验证码",
  useBackupCode: "使用备用码",
  trustDevice: "信任此设备",
  trustDeviceDescription: "在此设备上 30 天内不再要求两步验证。",
  verify: "验证",
  codeLengthMismatch: "验证码长度不正确",
  backToSignIn: "返回登录",
  done: "完成",
};

/** 最近登录方式插件（zh-CN）：key 与官方 `lastLoginMethodLocalization` 对齐 */
const zhCNLastLoginMethod = {
  lastUsed: "最近使用",
  lastUsedShort: "最近",
};

const zhHKOrganization: Record<string, string> = {
  ...zhCNOrganization,
  accept: "接受",
  acceptInvitationTitle: "組織邀請",
  acceptInvitationDescription: "你受邀以 {{role}} 身份加入 {{organization}}。",
  accepted: "已接受",
  cancelInvitation: "取消邀請",
  createOrganization: "建立組織",
  deleteOrganization: "刪除組織",
  deleteOrganizationDescription: "永久刪除該組織及其全部資料。所有成員將失去存取權限，且不可復原。",
  invitations: "邀請",
  inviteMember: "邀請成員",
  members: "成員",
  organizations: "組織",
  organizationsDescription: "建立組織以協作並管理共享存取權限。",
  organizationProfile: "組織資料",
  pending: "待處理",
  people: "成員",
  personalAccount: "個人帳戶",
  rejected: "已拒絕",
  removeMember: "移除成員",
  resendInvitation: "重發邀請",
  role: "角色",
  search: "搜尋…",
  status: "狀態",
  teams: "團隊",
  member: "成員",
  name: "名稱",
  namePlaceholder: "輸入組織名稱",
  noOrganizations: "暫無組織",
  noInvitations: "暫無邀請",
};

const zhCNEmailOtp = {
  emailOtp: "邮箱验证码",
  sendCode: "发送验证码",
  code: "验证码",
  verifyCode: "验证验证码",
  codeSentTo: "验证码已发送至 {{email}}",
  codeLengthMismatch: "请输入 {{length}} 位验证码",
  useDifferentEmail: "使用其他邮箱",
  codeSent: "验证码已发送",
  emailVerified: "邮箱已验证",
  confirmCurrentEmail: "确认当前邮箱",
  confirmNewEmail: "确认新邮箱",
  confirmEmailDescription: "输入我们发送至 {{email}} 的验证码以完成变更",
};

const zhCNPhoneNumber = {
  country: "国家/地区",
  invalidPhoneNumber: "请输入有效的手机号",
  phoneNumber: "手机号",
  phoneNumberPlaceholder: "请输入手机号",
  phoneCode: "验证码",
  sendCode: "发送验证码",
  verifyCode: "验证验证码",
  codeSentTo: "验证码已发送至 {{phoneNumber}}",
  codeLengthMismatch: "请输入 {{length}} 位验证码",
  useDifferentPhoneNumber: "使用其他手机号",
  usePassword: "使用密码",
  useVerificationCode: "使用验证码",
  forgotPassword: "忘记密码？",
  resetPassword: "重置密码",
  changePhoneNumber: "更换手机号",
  updatePhoneNumber: "更新手机号",
  phoneNumberUpdated: "手机号已更新",
  removePhoneNumber: "移除手机号",
  phoneNumberRemoved: "手机号已移除",
  removePhoneNumberTitle: "移除手机号",
  removePhoneNumberDescription: "移除后需重新验证才能使用手机号登录。",
  cancel: "取消",
};

const zhCNPasskey = {
  passkey: "通行密钥",
  addPasskey: "添加通行密钥",
  deletePasskey: "删除通行密钥 {{name}}",
  deletePasskeyTitle: "删除通行密钥",
  deletePasskeyWarning: "此操作不可撤销。删除后需重新添加才能使用该通行密钥登录。",
  passkeys: "通行密钥",
  passkeysDescription: "创建通行密钥，安全免密登录账户。",
  noPasskeys: "暂无通行密钥",
  name: "名称",
  renamePasskey: "重命名通行密钥",
  renamePasskeySuccess: "通行密钥已重命名",
};

const zhHKPasskey: Record<string, string> = { ...zhCNPasskey };

const zhHKEmailOtp = {
  emailOtp: "郵箱驗證碼",
  sendCode: "傳送驗證碼",
  code: "驗證碼",
  verifyCode: "驗證驗證碼",
  codeSentTo: "驗證碼已傳送至 {{email}}",
  codeLengthMismatch: "請輸入 {{length}} 位驗證碼",
  useDifferentEmail: "使用其他郵箱",
  codeSent: "驗證碼已傳送",
  emailVerified: "郵箱已驗證",
  confirmCurrentEmail: "確認目前郵箱",
  confirmNewEmail: "確認新郵箱",
  confirmEmailDescription: "輸入我們傳送至 {{email}} 的驗證碼以完成變更",
};

const zhHKPluginLocalization: PluginLocalization = {
  organization: zhHKOrganization,
  magicLink: {
    magicLink: "電郵登入",
    sendMagicLink: "傳送登入連結",
    magicLinkSent: "請查收電郵中的登入連結",
    magicLinkSentTo: "登入連結已傳送至 {{email}}",
  },
  multiSession: {
    switchAccount: "切換帳戶",
    addAccount: "新增帳戶",
    manageAccounts: "管理帳戶",
    manageAccountsDescription: "切換或移除目前瀏覽器中登入的帳戶。",
  },
  deleteUser: {
    deleteAccount: "刪除帳戶",
    deleteAccountDescription: "永久刪除帳戶及其資料，此操作不可復原。",
    deleteUserVerificationSent: "刪除確認電郵已傳送，請查收後完成驗證",
    deleteUserSuccess: "帳戶已刪除",
  },
  theme: {
    appearance: "外觀",
    theme: "主題",
    system: "跟隨系統",
    light: "淺色",
    dark: "深色",
  },
  apiKey: {
    ...zhCNApiKey,
    apiKey: "API Key",
    apiKeys: "API Keys",
    createApiKey: "建立 API Key",
    deleteApiKey: "刪除 API Key",
    expiration: "有效期",
    never: "永不過期",
    created: "建立時間",
    expires: "過期時間",
    enabled: "啟用",
    disabled: "停用",
    lastRequest: "最近使用",
    neverRequested: "從未使用",
    previousPage: "上一頁",
    nextPage: "下一頁",
  },
  twoFactor: {
    ...zhCNTwoFactor,
    twoFactor: "雙步驗證",
    twoFactorDescription: "登入時額外驗證一步，顯著降低帳戶被盜風險。",
    enableTwoFactor: "啟用雙步驗證",
    disableTwoFactor: "停用雙步驗證",
    twoFactorEnabled: "雙步驗證已啟用",
    twoFactorDisabled: "雙步驗證已停用",
    passwordConfirmation: "請輸入目前密碼以繼續",
    chooseEnrollmentMethod: "選擇驗證方式",
    authenticatorApp: "驗證器",
    deliveredCode: "電郵驗證碼",
    backupCodes: "備用碼",
    verify: "驗證",
    backToSignIn: "返回登入",
    done: "完成",
  },
  // 繁简字形一致（A-60）
  lastLoginMethod: { ...zhCNLastLoginMethod },
  passkey: zhHKPasskey,
  sso: zhCNSso,
  phoneNumber: zhCNPhoneNumber,
  emailOtp: zhHKEmailOtp,
};

const zhCNPluginLocalization: PluginLocalization = {
  organization: zhCNOrganization,
  magicLink: zhCNMagicLink,
  multiSession: zhCNMultiSession,
  deleteUser: zhCNDeleteUser,
  theme: zhCNTheme,
  apiKey: zhCNApiKey,
  twoFactor: zhCNTwoFactor,
  lastLoginMethod: zhCNLastLoginMethod,
  passkey: zhCNPasskey,
  sso: zhCNSso,
  phoneNumber: zhCNPhoneNumber,
  emailOtp: zhCNEmailOtp,
};

/**
 * 按 locale 返回插件文案（en 返回 undefined，使用官方英文默认）。
 *
 * @param locale - 应用 locale（zh-CN / zh-HK / en）
 * @returns 插件 localization（部分 key，深合并官方默认）
 */
export function getPluginLocalization(locale: string): PluginLocalization | undefined {
  switch (locale) {
    case "zh-CN":
      return zhCNPluginLocalization;
    case "zh-HK":
      return zhHKPluginLocalization;
    default:
      return undefined;
  }
}
