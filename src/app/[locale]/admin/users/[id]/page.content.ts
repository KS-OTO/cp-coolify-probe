import { t, type Dictionary } from "intlayer";

/**
 * 用户详情页字典（admin-user-detail）。
 *
 * 覆盖基本信息 Descriptions、OAuth 账户与最近会话表格的列名及空状态文案。
 */
const adminUserDetailContent = {
  key: "admin-user-detail",
  content: {
    userNotFound: t({
      "zh-CN": "用户不存在或已被删除",
      "zh-HK": "用戶不存在或已被刪除",
      en: "User not found or deleted",
    }),
    loadFailed: t({
      "zh-CN": "加载失败，请稍后重试",
      "zh-HK": "載入失敗，請稍後重試",
      en: "Failed to load. Please try again later.",
    }),
    actionFailed: t({
      "zh-CN": "操作失败，请重试",
      "zh-HK": "操作失敗，請重試",
      en: "Action failed. Please try again.",
    }),
    labelId: t({ "zh-CN": "ID", "zh-HK": "ID", en: "ID" }),
    labelName: t({ "zh-CN": "用户名", "zh-HK": "用戶名稱", en: "Username" }),
    labelEmail: t({ "zh-CN": "邮箱", "zh-HK": "郵箱", en: "Email" }),
    labelEmailVerified: t({ "zh-CN": "邮箱验证", "zh-HK": "郵箱驗證", en: "Email Verified" }),
    labelAppAccount: t({ "zh-CN": "APP 账号", "zh-HK": "APP 帳號", en: "APP Account" }),
    appAccountUnlinked: t({
      "zh-CN": "无关联（v2 独立账号）",
      "zh-HK": "無關聯（v2 獨立帳號）",
      en: "Not linked (v2-only account)",
    }),
    labelPhone: t({ "zh-CN": "手机号", "zh-HK": "手機號碼", en: "Phone" }),
    labelPhoneVerified: t({ "zh-CN": "手机验证", "zh-HK": "手機驗證", en: "Phone Verified" }),
    phoneUnboundHint: t({
      "zh-CN": "尚未绑定手机号（用户可在账户安全中绑定并验证）",
      "zh-HK": "尚未綁定手機號碼（使用者可在帳戶安全中綁定並驗證）",
      en: "No phone bound yet (users can bind and verify one under Account Security)",
    }),
    copyPhone: t({ "zh-CN": "复制手机号", "zh-HK": "複製手機號碼", en: "Copy phone number" }),
    phoneCopied: t({
      "zh-CN": "手机号已复制",
      "zh-HK": "手機號碼已複製",
      en: "Phone number copied",
    }),
    copiedFailed: t({ "zh-CN": "复制失败", "zh-HK": "複製失敗", en: "Copy failed" }),
    verified: t({ "zh-CN": "已验证", "zh-HK": "已驗證", en: "Verified" }),
    unverified: t({ "zh-CN": "未验证", "zh-HK": "未驗證", en: "Unverified" }),
    labelRole: t({ "zh-CN": "角色", "zh-HK": "角色", en: "Role" }),
    roleDisabledSuffix: t({ "zh-CN": "（已禁用）", "zh-HK": "（已停用）", en: " (disabled)" }),
    labelStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    statusBanned: t({ "zh-CN": "已禁用", "zh-HK": "已停用", en: "Banned" }),
    statusPendingEmail: t({
      "zh-CN": "待邮箱验证",
      "zh-HK": "待電郵驗證",
      en: "Pending email verification",
    }),
    statusActive: t({ "zh-CN": "正常", "zh-HK": "正常", en: "Active" }),
    labelLastLogin: t({
      "zh-CN": "最近登录方式",
      "zh-HK": "最近登入方式",
      en: "Last Login Method",
    }),
    labelCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "建立時間", en: "Created At" }),
    labelUpdatedAt: t({ "zh-CN": "更新时间", "zh-HK": "更新時間", en: "Updated At" }),
    // ── 语义分组信息卡 ──
    groupIdentity: t({ "zh-CN": "账户标识", "zh-HK": "帳戶標識", en: "Account Identity" }),
    groupContact: t({ "zh-CN": "联系方式", "zh-HK": "聯絡方式", en: "Contact" }),
    groupProfile: t({ "zh-CN": "个人资料", "zh-HK": "個人資料", en: "Profile" }),
    groupSecurity: t({ "zh-CN": "权限与安全", "zh-HK": "權限與安全", en: "Access & Security" }),
    groupTimeline: t({ "zh-CN": "时间线", "zh-HK": "時間線", en: "Timeline" }),
    groupExternal: t({
      "zh-CN": "外部身份与封禁",
      "zh-HK": "外部身份與封停",
      en: "External Identity & Ban",
    }),
    labelBio: t({ "zh-CN": "个人简介", "zh-HK": "個人簡介", en: "Bio" }),
    labelTimezone: t({ "zh-CN": "时区", "zh-HK": "時區", en: "Timezone" }),
    labelLocale: t({ "zh-CN": "语言偏好", "zh-HK": "語言偏好", en: "Locale" }),
    labelTwoFactor: t({ "zh-CN": "两步验证", "zh-HK": "兩步驗證", en: "Two-Factor" }),
    twoFactorEnabled: t({ "zh-CN": "已启用", "zh-HK": "已啟用", en: "Enabled" }),
    twoFactorDisabled: t({ "zh-CN": "未启用", "zh-HK": "未啟用", en: "Disabled" }),
    labelMustChangePassword: t({
      "zh-CN": "首登强制改密",
      "zh-HK": "首登強制改密",
      en: "Must Change Password",
    }),
    mustChangePasswordYes: t({ "zh-CN": "待修改", "zh-HK": "待修改", en: "Required" }),
    mustChangePasswordNo: t({ "zh-CN": "无需修改", "zh-HK": "無需修改", en: "Not required" }),
    labelBanReason: t({ "zh-CN": "禁用原因", "zh-HK": "停用原因", en: "Ban Reason" }),
    oauthTab: t({
      "zh-CN": "关联 OAuth 账户（{count}）",
      "zh-HK": "關聯 OAuth 帳戶（{count}）",
      en: "Linked OAuth Accounts ({count})",
    }),
    sessionsTab: t({
      "zh-CN": "活跃会话（{count}）",
      "zh-HK": "活躍會話（{count}）",
      en: "Active Sessions ({count})",
    }),
    oauthEmpty: t({
      "zh-CN": "未关联任何 OAuth 账户",
      "zh-HK": "未關聯任何 OAuth 帳戶",
      en: "No linked OAuth accounts",
    }),
    sessionsEmpty: t({
      "zh-CN": "暂无会话记录",
      "zh-HK": "暫無會話記錄",
      en: "No session records",
    }),
    colProvider: t({ "zh-CN": "Provider", "zh-HK": "Provider", en: "Provider" }),
    colAccountId: t({ "zh-CN": "Account ID", "zh-HK": "Account ID", en: "Account ID" }),
    colLinkedAt: t({ "zh-CN": "关联时间", "zh-HK": "關聯時間", en: "Linked At" }),
    colIp: t({ "zh-CN": "IP", "zh-HK": "IP", en: "IP" }),
    colUserAgent: t({ "zh-CN": "User-Agent", "zh-HK": "User-Agent", en: "User-Agent" }),
    colSessionCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "建立時間", en: "Created At" }),
    colExpiresAt: t({ "zh-CN": "过期时间", "zh-HK": "過期時間", en: "Expires At" }),
    // ── #138 账户操作区 ──
    roleSave: t({ "zh-CN": "保存角色", "zh-HK": "儲存角色", en: "Save Role" }),
    roleUpdated: t({ "zh-CN": "角色已更新", "zh-HK": "角色已更新", en: "Role updated" }),
    banAction: t({ "zh-CN": "禁用账号", "zh-HK": "停用帳號", en: "Disable account" }),
    enableAction: t({ "zh-CN": "启用账号", "zh-HK": "啟用帳號", en: "Enable account" }),
    banConfirmDesc: t({
      "zh-CN": "将禁用该账号并立即销毁其全部会话与 API Key，确认继续？",
      "zh-HK": "將停用該帳號並立即銷毀其全部會話與 API Key，確認繼續？",
      en: "This disables the account and revokes all sessions and API keys. Continue?",
    }),
    enableConfirmDesc: t({
      "zh-CN": "将恢复该账号登录能力，确认继续？",
      "zh-HK": "將恢復該帳號登入能力，確認繼續？",
      en: "This restores the account's ability to sign in. Continue?",
    }),
    statusUpdated: t({ "zh-CN": "状态已更新", "zh-HK": "狀態已更新", en: "Status updated" }),
    resetPassword: t({ "zh-CN": "重置密码", "zh-HK": "重設密碼", en: "Reset Password" }),
    resetConfirmDesc: t({
      "zh-CN": "将为该用户生成新的一次性密码，原密码立即失效，确认继续？",
      "zh-HK": "將為該用戶生成新的一次性密碼，原密碼立即失效，確認繼續？",
      en: "A new one-time password will be generated and the old one invalidated. Continue?",
    }),
    passwordReset: t({ "zh-CN": "密码已重置", "zh-HK": "密碼已重設", en: "Password reset" }),
    resetTwoFactor: t({ "zh-CN": "重置两步验证", "zh-HK": "重設兩步驗證", en: "Reset Two-Factor" }),
    resetTwoFactorConfirmDesc: t({
      "zh-CN":
        "将删除该用户的两步验证绑定与恢复码，并吊销其全部会话；用户需重新登录并重新绑定。确认继续？",
      "zh-HK":
        "將刪除該用戶的兩步驗證綁定與恢復碼，並吊銷其全部會話；用戶需重新登入並重新綁定。確認繼續？",
      en: "This removes the user's authenticator and recovery codes and revokes all sessions. They must sign in and set up again. Continue?",
    }),
    twoFactorReset: t({
      "zh-CN": "两步验证已重置",
      "zh-HK": "兩步驗證已重設",
      en: "Two-factor reset",
    }),
    oneTimePassword: t({
      "zh-CN": "一次性密码（仅展示一次）",
      "zh-HK": "一次性密碼（僅展示一次）",
      en: "One-time password (shown only once)",
    }),
    copied: t({ "zh-CN": "已复制", "zh-HK": "已複製", en: "Copied" }),
    copyFailed: t({ "zh-CN": "复制失败", "zh-HK": "複製失敗", en: "Copy failed" }),
    forceLogout: t({
      "zh-CN": "强制下线全部会话",
      "zh-HK": "強制下線全部會話",
      en: "Force logout all sessions",
    }),
    forceLogoutConfirmDesc: t({
      "zh-CN": "将撤销该用户全部会话，确认继续？",
      "zh-HK": "將撤銷該用戶全部會話，確認繼續？",
      en: "All sessions of this user will be revoked. Continue?",
    }),
    forceLoggedOut: t({
      "zh-CN": "已下线（{count} 个会话）",
      "zh-HK": "已下線（{count} 個會話）",
      en: "Logged out ({count} sessions)",
    }),
    confirm: t({ "zh-CN": "确认", "zh-HK": "確認", en: "Confirm" }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    // A-64：删除用户入口（软删 + 匿名化；LAST_ADMIN 由 procedure 409 拒绝）
    deleteUser: t({ "zh-CN": "删除用户", "zh-HK": "刪除使用者", en: "Delete user" }),
    deleteConfirmDesc: t({
      "zh-CN": "将软删除该用户并匿名化邮箱、吊销全部会话与 API Key；此操作不可撤销，确认继续？",
      "zh-HK": "將軟刪除該使用者並匿名化電郵、撤銷全部會話與 API Key；此操作不可復原，確認繼續？",
      en: "The user will be soft-deleted, the email anonymized, and all sessions and API keys revoked. This cannot be undone. Continue?",
    }),
    // ── #138 会话口径与审计归集 ──
    loginLogsTab: t({ "zh-CN": "登录日志", "zh-HK": "登入日誌", en: "Login Logs" }),
    opLogsTab: t({ "zh-CN": "操作日志", "zh-HK": "操作日誌", en: "Operation Logs" }),
    logsEmpty: t({ "zh-CN": "暂无记录", "zh-HK": "暫無記錄", en: "No records" }),
    prevPage: t({ "zh-CN": "上一页", "zh-HK": "上一頁", en: "Previous" }),
    nextPage: t({ "zh-CN": "下一页", "zh-HK": "下一頁", en: "Next" }),
    pageIndicator: t({
      "zh-CN": "{page} / {total}",
      "zh-HK": "{page} / {total}",
      en: "{page} / {total}",
    }),
    // ── Phase 3：封禁原因/时长、到期与外部角色、会话吊销、只读权限矩阵 ──
    labelBanExpires: t({ "zh-CN": "封禁到期", "zh-HK": "封停到期", en: "Ban Expires" }),
    labelExternalRole: t({ "zh-CN": "外部角色", "zh-HK": "外部角色", en: "External Role" }),
    labelExternalRoleProvider: t({
      "zh-CN": "外部角色来源",
      "zh-HK": "外部角色來源",
      en: "External Role Provider",
    }),
    banReasonLabel: t({ "zh-CN": "封禁原因", "zh-HK": "封停原因", en: "Ban Reason" }),
    banReasonPlaceholder: t({
      "zh-CN": "填写封禁原因（≤256 字）",
      "zh-HK": "填寫封停原因（≤256 字）",
      en: "Reason for the ban (max 256 characters)",
    }),
    banDurationLabel: t({ "zh-CN": "封禁时长", "zh-HK": "封停時長", en: "Ban Duration" }),
    banDurationPermanent: t({
      "zh-CN": "永久封禁",
      "zh-HK": "永久封停",
      en: "Permanent",
    }),
    banDurationDays: t({ "zh-CN": "{days} 天", "zh-HK": "{days} 天", en: "{days} days" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    revokeSession: t({ "zh-CN": "吊销会话", "zh-HK": "撤銷工作階段", en: "Revoke session" }),
    revokeSessionConfirmDesc: t({
      "zh-CN": "该会话将立即失效，对应设备需要重新登录。确认继续？",
      "zh-HK": "該工作階段將立即失效，對應裝置需要重新登入。確認繼續？",
      en: "This session will be revoked immediately and the device must sign in again. Continue?",
    }),
    sessionRevoked: t({
      "zh-CN": "会话已吊销",
      "zh-HK": "工作階段已撤銷",
      en: "Session revoked",
    }),
    sessionRevokeFailed: t({
      "zh-CN": "吊销会话失败",
      "zh-HK": "撤銷工作階段失敗",
      en: "Could not revoke the session",
    }),
    sessionImpersonated: t({
      "zh-CN": "代登录",
      "zh-HK": "代登入",
      en: "Impersonated",
    }),
    sessionsLoadFailed: t({
      "zh-CN": "会话加载失败",
      "zh-HK": "工作階段載入失敗",
      en: "Could not load sessions",
    }),
    permissionsTab: t({
      "zh-CN": "角色权限",
      "zh-HK": "角色權限",
      en: "Role Permissions",
    }),
    colResource: t({ "zh-CN": "资源", "zh-HK": "資源", en: "Resource" }),
    colPermission: t({ "zh-CN": "权限", "zh-HK": "權限", en: "Permission" }),
    permissionsNone: t({ "zh-CN": "无", "zh-HK": "無", en: "None" }),
    permissionsNoBuiltin: t({
      "zh-CN": "自定义角色没有官方内置语句，权限由角色目录配置决定。",
      "zh-HK": "自訂角色沒有官方內建語句，權限由角色目錄設定決定。",
      en: "Custom roles have no built-in statements; permissions come from the role catalog.",
    }),
    permissionsReadOnlyNote: t({
      "zh-CN": "只读展示官方 admin / user 角色的默认语句（与后端 admin 插件同源常量）。",
      "zh-HK": "唯讀展示官方 admin / user 角色的預設語句（與後端 admin 插件同源常量）。",
      en: "Read-only view of the built-in admin / user statements (same constants as the backend admin plugin).",
    }),
  },
} satisfies Dictionary;

export default adminUserDetailContent;
