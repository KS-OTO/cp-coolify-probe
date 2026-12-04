import { t, type Dictionary } from "intlayer";

/**
 * 系统设置页字典（admin-system）。
 *
 * 覆盖页面标题、三组设置卡片（站点信息/安全策略/邮件模板）的字段标签、
 * 占位符与保存反馈消息。
 */
const adminSystemContent = {
  key: "admin-system",
  content: {
    title: t({ "zh-CN": "系统设置", "zh-HK": "系統設定", en: "System Settings" }),
    description: t({
      "zh-CN": "配置站点品牌、安全策略与系统高级选项",
      "zh-HK": "配置站點品牌、安全策略與系統高級選項",
      en: "Configure site branding, security policy, and advanced options",
    }),
    tabSite: t({ "zh-CN": "站点信息", "zh-HK": "站點資訊", en: "Site" }),
    tabSecurity: t({ "zh-CN": "账号与安全", "zh-HK": "帳號與安全", en: "Account & Security" }),
    tabStorage: t({ "zh-CN": "对象存储", "zh-HK": "對象存儲", en: "Object Storage" }),
    tabAdvanced: t({ "zh-CN": "高级", "zh-HK": "高級", en: "Advanced" }),
    advancedTitle: t({
      "zh-CN": "相关管理入口",
      "zh-HK": "相關管理入口",
      en: "Related management pages",
    }),
    advancedDescription: t({
      "zh-CN": "邮件发件人与模板、短信通道、运行状态在独立页面管理。",
      "zh-HK": "郵件寄件人與範本、短訊通道、運行狀態在獨立頁面管理。",
      en: "Email senders/templates, SMS channels, and runtime status live on dedicated pages.",
    }),
    linkEmail: t({ "zh-CN": "邮件管理", "zh-HK": "郵件管理", en: "Email management" }),
    linkSms: t({ "zh-CN": "短信通道", "zh-HK": "短訊通道", en: "SMS channels" }),
    linkStatus: t({ "zh-CN": "运行状态", "zh-HK": "運行狀態", en: "Runtime status" }),
    groupSite: t({ "zh-CN": "站点信息", "zh-HK": "站點資訊", en: "Site Information" }),
    groupSiteDescription: t({
      "zh-CN": "站点基础信息与对外展示配置",
      "zh-HK": "站點基礎資訊與對外展示配置",
      en: "Basic site info and public-facing configuration",
    }),
    groupSecurity: t({ "zh-CN": "安全策略", "zh-HK": "安全策略", en: "Security Policy" }),
    groupSecurityDescription: t({
      "zh-CN": "登录安全与账号保护策略",
      "zh-HK": "登入安全與帳號保護策略",
      en: "Login security and account protection policies",
    }),
    groupEmail: t({ "zh-CN": "邮件模板", "zh-HK": "郵件範本", en: "Email Templates" }),
    groupRegistration: t({ "zh-CN": "注册设置", "zh-HK": "註冊設定", en: "Registration" }),
    groupRegistrationDescription: t({
      "zh-CN": "控制平台是否开放注册，以及注册使用的唯一账号标识",
      "zh-HK": "控制平台是否開放註冊，以及註冊使用的唯一帳號標識",
      en: "Control whether registration is open and which unique account identifier is used",
    }),
    registrationAllow: t({
      "zh-CN": "允许新用户注册",
      "zh-HK": "允許新用戶註冊",
      en: "Allow registration",
    }),
    registrationAllowHint: t({
      "zh-CN": "关闭后注册页显示提示，且服务端拒绝注册请求",
      "zh-HK": "關閉後註冊頁顯示提示，且服務端拒絕註冊請求",
      en: "When off, the sign-up page shows a notice and the server rejects registration",
    }),
    registrationIdentifier: t({
      "zh-CN": "账号唯一标识",
      "zh-HK": "帳號唯一標識",
      en: "Unique identifier",
    }),
    registrationIdentifierEmail: t({ "zh-CN": "邮箱", "zh-HK": "電郵", en: "Email" }),
    registrationIdentifierUsername: t({ "zh-CN": "用户名", "zh-HK": "用戶名稱", en: "Username" }),
    registrationIdentifierHint: t({
      "zh-CN": "用户名模式下注册表单强制填写唯一用户名；邮箱仍作为联系方式与找回通道。",
      "zh-HK": "用戶名稱模式下註冊表單強制填寫唯一用戶名稱；電郵仍作為聯絡方式與找回通道。",
      en: "Username mode requires a unique username at sign-up; email remains the contact and recovery channel.",
    }),
    groupLoginMethods: t({
      "zh-CN": "登录方式",
      "zh-HK": "登入方式",
      en: "Sign-in methods",
    }),
    groupLoginMethodsDescription: t({
      "zh-CN": "选择登录页允许使用的登录方式；未启用的方式在前后端一并关闭",
      "zh-HK": "選擇登入頁允許使用的登入方式；未啟用的方式在前後端一併關閉",
      en: "Choose the methods allowed on the sign-in page; disabled methods are rejected by both UI and server",
    }),
    loginMethodPassword: t({
      "zh-CN": "邮箱 + 密码",
      "zh-HK": "電郵 + 密碼",
      en: "Email + password",
    }),
    loginMethodMagicLink: t({
      "zh-CN": "邮件魔法链接",
      "zh-HK": "電郵魔法連結",
      en: "Magic link",
    }),
    loginMethodEmailOtp: t({
      "zh-CN": "邮箱验证码",
      "zh-HK": "電郵驗證碼",
      en: "Email code",
    }),
    loginMethodAtLeastOneHint: t({
      "zh-CN": "至少启用一种登录方式；最后一种启用中的方式不可关闭。",
      "zh-HK": "至少啟用一種登入方式；最後一種啟用中的方式不可關閉。",
      en: "At least one sign-in method must stay enabled; the last enabled method cannot be turned off.",
    }),
    groupEmailDescription: t({
      "zh-CN": "系统邮件发件人与默认页脚",
      "zh-HK": "系統郵件寄件人與預設頁尾",
      en: "System email sender and default footer",
    }),
    siteName: t({ "zh-CN": "站点名称", "zh-HK": "站點名稱", en: "Site Name" }),
    siteNamePlaceholder: t({
      "zh-CN": "如 Open Template",
      "zh-HK": "如 Open Template",
      en: "e.g. Open Template",
    }),
    siteDescription: t({ "zh-CN": "站点描述", "zh-HK": "站點描述", en: "Site Description" }),
    siteDescriptionPlaceholder: t({
      "zh-CN": "一句话介绍站点",
      "zh-HK": "一句話介紹站點",
      en: "A one-line description of the site",
    }),
    siteUrl: t({ "zh-CN": "站点地址", "zh-HK": "站點網址", en: "Site URL" }),
    siteUrlPlaceholder: t({
      "zh-CN": "https://example.com",
      "zh-HK": "https://example.com",
      en: "https://example.com",
    }),
    siteLogo: t({ "zh-CN": "站点 Logo", "zh-HK": "站點 Logo", en: "Site Logo" }),
    siteLogoHint: t({
      "zh-CN": "用于浏览器标签页与分享图标；建议方形 PNG/JPEG/WebP，≤2MB",
      "zh-HK": "用於瀏覽器分頁與分享圖示；建議方形 PNG/JPEG/WebP，≤2MB",
      en: "Used for the browser tab and share icon; square PNG/JPEG/WebP, ≤2MB",
    }),
    siteLogoUpload: t({ "zh-CN": "上传 Logo", "zh-HK": "上傳 Logo", en: "Upload logo" }),
    siteLogoReplace: t({ "zh-CN": "更换 Logo", "zh-HK": "更換 Logo", en: "Replace logo" }),
    siteLogoRemove: t({ "zh-CN": "移除 Logo", "zh-HK": "移除 Logo", en: "Remove logo" }),
    siteLogoUploadFailed: t({
      "zh-CN": "Logo 上传失败，请稍后重试",
      "zh-HK": "Logo 上傳失敗，請稍後重試",
      en: "Logo upload failed. Please try again.",
    }),
    siteLogoSaved: t({
      "zh-CN": "站点 Logo 已更新",
      "zh-HK": "站點 Logo 已更新",
      en: "Site logo updated",
    }),
    siteLogoRemoved: t({
      "zh-CN": "站点 Logo 已移除",
      "zh-HK": "站點 Logo 已移除",
      en: "Site logo removed",
    }),
    securityTwoFactorRequired: t({
      "zh-CN": "强制两步验证",
      "zh-HK": "強制雙重驗證",
      en: "Require Two-Factor Authentication",
    }),
    securitySessionTimeout: t({
      "zh-CN": "会话超时（分钟）",
      "zh-HK": "工作階段逾時（分鐘）",
      en: "Session Timeout (minutes)",
    }),
    securitySessionUpdateAge: t({
      "zh-CN": "会话续期窗口（分钟）",
      "zh-HK": "工作階段續期視窗（分鐘）",
      en: "Session refresh window (minutes)",
    }),
    securitySessionFresh: t({
      "zh-CN": "敏感操作新鲜度（分钟）",
      "zh-HK": "敏感操作新鮮度（分鐘）",
      en: "Sensitive-action freshness (minutes)",
    }),
    securityMaxLoginAttempts: t({
      "zh-CN": "最大登录尝试次数",
      "zh-HK": "最大登入嘗試次數",
      en: "Max Login Attempts",
    }),
    securityLoginWindow: t({
      "zh-CN": "登录尝试统计窗口（分钟）",
      "zh-HK": "登入嘗試統計視窗（分鐘）",
      en: "Login attempt window (minutes)",
    }),
    groupPassword: t({ "zh-CN": "密码策略", "zh-HK": "密碼策略", en: "Password Policy" }),
    groupPasswordDescription: t({
      "zh-CN": "密码长度与泄露密码检测；仅影响未来设置/修改密码。",
      "zh-HK": "密碼長度與洩露密碼檢測；僅影響未來設定/修改密碼。",
      en: "Password length and breach detection; applies to future password changes.",
    }),
    passwordMinLength: t({ "zh-CN": "最小长度", "zh-HK": "最小長度", en: "Minimum length" }),
    passwordMaxLength: t({ "zh-CN": "最大长度", "zh-HK": "最大長度", en: "Maximum length" }),
    passwordBreachCheck: t({
      "zh-CN": "拒绝已泄露密码（HIBP）",
      "zh-HK": "拒絕已洩露密碼（HIBP）",
      en: "Reject breached passwords (HIBP)",
    }),
    passwordBreachEnvHint: t({
      "zh-CN": "部署环境设置 HIBP_PASSWORD_CHECK=disabled 时，此开关会被强制关闭。",
      "zh-HK": "部署環境設置 HIBP_PASSWORD_CHECK=disabled 時，此開關會被強制關閉。",
      en: "When the deployment sets HIBP_PASSWORD_CHECK=disabled, this switch is forced off.",
    }),
    groupAccountLifecycle: t({
      "zh-CN": "账号生命周期",
      "zh-HK": "帳號生命週期",
      en: "Account Lifecycle",
    }),
    groupAccountLifecycleDescription: t({
      "zh-CN": "依赖邮件投递；未就绪时服务端强制关闭相关入口。",
      "zh-HK": "依賴郵件投遞；未就緒時服務端強制關閉相關入口。",
      en: "Depends on email delivery; server forces these off when delivery is unavailable.",
    }),
    requireEmailVerification: t({
      "zh-CN": "注册后要求邮箱验证",
      "zh-HK": "註冊後要求郵箱驗證",
      en: "Require email verification",
    }),
    allowChangeEmail: t({
      "zh-CN": "允许用户自助改邮箱",
      "zh-HK": "允許用戶自助改郵箱",
      en: "Allow self-service email change",
    }),
    allowDeleteAccount: t({
      "zh-CN": "允许用户自助注销",
      "zh-HK": "允許用戶自助註銷",
      en: "Allow self-service account deletion",
    }),
    groupTwoFactorPolicy: t({
      "zh-CN": "两步验证策略",
      "zh-HK": "雙重驗證策略",
      en: "Two-Factor Policy",
    }),
    groupTwoFactorPolicyDescription: t({
      "zh-CN": "第二因子方式、可信设备与失败锁定；修改后重建认证实例。",
      "zh-HK": "第二因子方式、可信裝置與失敗鎖定；修改後重建認證實例。",
      en: "Second-factor methods, trusted devices, and lockout; changes rebuild the auth instance.",
    }),
    twoFactorEmailOtp: t({
      "zh-CN": "允许邮件验证码作为第二因子",
      "zh-HK": "允許郵件驗證碼作為第二因子",
      en: "Allow email OTP as a second factor",
    }),
    twoFactorTrustedDays: t({
      "zh-CN": "可信设备保留天数（0=不记住）",
      "zh-HK": "可信裝置保留天數（0=不記住）",
      en: "Trusted-device days (0 = do not remember)",
    }),
    twoFactorLockoutAttempts: t({
      "zh-CN": "连续失败锁定阈值",
      "zh-HK": "連續失敗鎖定閾值",
      en: "Failed-attempt lockout threshold",
    }),
    twoFactorLockoutMinutes: t({
      "zh-CN": "锁定时长（分钟）",
      "zh-HK": "鎖定時長（分鐘）",
      en: "Lockout duration (minutes)",
    }),
    twoFactorBackupCodes: t({
      "zh-CN": "备用码数量",
      "zh-HK": "備用碼數量",
      en: "Backup codes count",
    }),
    twoFactorAllowPasswordless: t({
      "zh-CN": "允许无密码账号管理 2FA",
      "zh-HK": "允許無密碼帳號管理 2FA",
      en: "Allow passwordless accounts to manage 2FA",
    }),
    groupCaptcha: t({
      "zh-CN": "人机验证（Captcha）",
      "zh-HK": "人機驗證（Captcha）",
      en: "Human Verification (Captcha)",
    }),
    groupCaptchaDescription: t({
      "zh-CN": "Cloudflare Turnstile：按端点保护注册、登录与密码重置",
      "zh-HK": "Cloudflare Turnstile：按端點保護註冊、登入與密碼重設",
      en: "Cloudflare Turnstile: protect sign-up, sign-in, and password reset per endpoint",
    }),
    captchaEnabled: t({
      "zh-CN": "启用人机验证",
      "zh-HK": "啟用人機驗證",
      en: "Enable human verification",
    }),
    captchaProvider: t({
      "zh-CN": "供应商",
      "zh-HK": "供應商",
      en: "Provider",
    }),
    captchaProviderTurnstile: t({
      "zh-CN": "Cloudflare Turnstile",
      "zh-HK": "Cloudflare Turnstile",
      en: "Cloudflare Turnstile",
    }),
    captchaSiteKey: t({ "zh-CN": "站点密钥", "zh-HK": "站點密鑰", en: "Site key" }),
    captchaSiteKeyPlaceholder: t({
      "zh-CN": "Turnstile site key",
      "zh-HK": "Turnstile site key",
      en: "Turnstile site key",
    }),
    captchaSecret: t({ "zh-CN": "密钥", "zh-HK": "密鑰", en: "Secret key" }),
    captchaSecretPlaceholder: t({
      "zh-CN": "留空表示保持现有密钥",
      "zh-HK": "留空表示保持現有密鑰",
      en: "Leave blank to keep the current secret",
    }),
    captchaSecretConfigured: t({
      "zh-CN": "已配置密钥（仅服务端保存，永不回传）",
      "zh-HK": "已配置密鑰（僅服務端保存，永不回傳）",
      en: "Secret configured (server-side only, never returned)",
    }),
    captchaEndpointHint: t({
      "zh-CN": "保存后立即重建认证实例；未携带有效令牌的请求将被拒绝",
      "zh-HK": "儲存後立即重建認證實例；未攜帶有效權杖的請求將被拒絕",
      en: "The auth instance is rebuilt on save; requests without a valid token are rejected",
    }),
    captchaEndpointSignUp: t({
      "zh-CN": "注册（sign-up/email）",
      "zh-HK": "註冊（sign-up/email）",
      en: "Sign-up (sign-up/email)",
    }),
    captchaEndpointSignIn: t({
      "zh-CN": "登录（sign-in/email）",
      "zh-HK": "登入（sign-in/email）",
      en: "Sign-in (sign-in/email)",
    }),
    captchaEndpointReset: t({
      "zh-CN": "重置密码（request-password-reset）",
      "zh-HK": "重設密碼（request-password-reset）",
      en: "Password reset (request-password-reset)",
    }),
    captchaEndpointChangePassword: t({
      "zh-CN": "修改密码（change-password）",
      "zh-HK": "修改密碼（change-password）",
      en: "Change password (change-password)",
    }),
    captchaEndpointSignInUsername: t({
      "zh-CN": "用户名登录（sign-in/username）",
      "zh-HK": "使用者名稱登入（sign-in/username）",
      en: "Username sign-in (sign-in/username)",
    }),
    captchaEndpointSignInSocial: t({
      "zh-CN": "社交登录（sign-in/social）",
      "zh-HK": "社交登入（sign-in/social）",
      en: "Social sign-in (sign-in/social)",
    }),
    captchaEndpointSendOtp: t({
      "zh-CN": "发送邮箱验证码（send-verification-otp）",
      "zh-HK": "發送郵箱驗證碼（send-verification-otp）",
      en: "Send email OTP (send-verification-otp)",
    }),
    captchaEndpointSignInEmailOtp: t({
      "zh-CN": "邮箱验证码登录（sign-in/email-otp）",
      "zh-HK": "郵箱驗證碼登入（sign-in/email-otp）",
      en: "Email OTP sign-in (sign-in/email-otp)",
    }),
    captchaEndpointEmailOtpReset: t({
      "zh-CN": "邮箱验证码重置密码（email-otp/request-reset）",
      "zh-HK": "郵箱驗證碼重設密碼（email-otp/request-reset）",
      en: "Email OTP password reset (email-otp/request-reset)",
    }),
    captchaEndpointPhoneSendOtp: t({
      "zh-CN": "发送短信验证码（phone-number/send-otp）",
      "zh-HK": "發送短訊驗證碼（phone-number/send-otp）",
      en: "Send SMS OTP (phone-number/send-otp)",
    }),
    captchaEndpointPhoneReset: t({
      "zh-CN": "手机号重置密码（phone-number/request-reset）",
      "zh-HK": "手機號重設密碼（phone-number/request-reset）",
      en: "Phone password reset (phone-number/request-reset)",
    }),
    captchaEndpointPhoneSignIn: t({
      "zh-CN": "手机号登录（sign-in/phone-number）",
      "zh-HK": "手機號登入（sign-in/phone-number）",
      en: "Phone sign-in (sign-in/phone-number)",
    }),
    emailFromName: t({ "zh-CN": "发件人名称", "zh-HK": "寄件人名稱", en: "Sender Name" }),
    emailFromNamePlaceholder: t({
      "zh-CN": "如 Open Template 团队",
      "zh-HK": "如 Open Template 團隊",
      en: "e.g. Open Template Team",
    }),
    emailFromAddress: t({ "zh-CN": "发件人地址", "zh-HK": "寄件人地址", en: "Sender Address" }),
    emailFromAddressPlaceholder: t({
      "zh-CN": "noreply@example.com",
      "zh-HK": "noreply@example.com",
      en: "noreply@example.com",
    }),
    emailFooterText: t({
      "zh-CN": "邮件页脚文案",
      "zh-HK": "郵件頁尾文字",
      en: "Email Footer Text",
    }),
    emailFooterTextPlaceholder: t({
      "zh-CN": "显示在所有系统邮件底部",
      "zh-HK": "顯示在所有系統郵件底部",
      en: "Shown at the bottom of all system emails",
    }),
    save: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    saving: t({ "zh-CN": "保存中...", "zh-HK": "儲存中...", en: "Saving..." }),
    msgSiteSaved: t({
      "zh-CN": "站点信息已保存",
      "zh-HK": "站點資訊已儲存",
      en: "Site information saved",
    }),
    msgSecuritySaved: t({
      "zh-CN": "安全策略已保存",
      "zh-HK": "安全策略已儲存",
      en: "Security policy saved",
    }),
    msgEmailSaved: t({
      "zh-CN": "邮件模板已保存",
      "zh-HK": "郵件範本已儲存",
      en: "Email templates saved",
    }),
    msgSaveFailed: t({
      "zh-CN": "保存失败，请稍后重试",
      "zh-HK": "儲存失敗，請稍後重試",
      en: "Failed to save settings",
    }),
    retry: t({ "zh-CN": "重试", "zh-HK": "重試", en: "Retry" }),
    maintenanceTitle: t({ "zh-CN": "维护模式", "zh-HK": "維護模式", en: "Maintenance Mode" }),
    maintenanceDisabledNote: t({
      "zh-CN":
        "本期不启用：维护模式开关尚未接入 system_settings，维护页 /maintenance 仅作为固定路由呈现，不会自动拦截访客。上线前请通过发布流程公告维护窗口。",
      "zh-HK":
        "本期不啟用：維護模式開關尚未接入 system_settings，維護頁 /maintenance 僅作為固定路由呈現，不會自動攔截訪客。上線前請透過發佈流程公告維護窗口。",
      en: "Not enabled in this release: the maintenance switch is not yet wired to system_settings, and /maintenance is only a static route that never intercepts visitors. Announce maintenance windows through the release process instead.",
    }),
    msgLoadFailed: t({
      "zh-CN": "加载失败，请稍后重试",
      "zh-HK": "載入失敗，請稍後重試",
      en: "Failed to load settings",
    }),
  },
} satisfies Dictionary;

export default adminSystemContent;
