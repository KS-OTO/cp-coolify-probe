import { t, type Dictionary } from "intlayer";

/**
 * auth 流程补充文案字典（auth-flows）。
 *
 * 官方 better-auth-ui 组件只覆盖「常规」文案；本项目在修复审计缺陷时新增的
 * 状态说明（注册闭环 A-01、验证邮箱空态 A-38、改邮箱 pending A-34、
 * 删号落点与跨设备说明 A-35、2FA 覆盖面披露 A-05）需要三语键，
 * 统一落在本字典，避免散落在组件里硬编码中文（A-60 的根因之一）。
 *
 * 字典 key：`auth-flows`（全局唯一）。
 * 消费方：`src/components/auth/{verify-email,change-email,delete-account,two-factor-settings}.tsx`、
 * `src/app/[locale]/auth/**` 路由 metadata。
 *
 * @remarks 官方 localization 段（errors/auth/settings）继续走
 * `src/lib/auth/localization.ts`；本字典只放官方没有键的自增文案。
 *
 * 结构：三语按行并列（`LOCALE_ROWS`），避免同一组 key 在三个 locale 对象里
 * 重复声明——qlty `similar-code` 判定的是结构重复，而这里只有一份 key 清单。
 */
type LocaleRow = readonly [key: string, zhCN: string, zhHK: string, en: string];

/** 三语并列的字典条目（单一真源） */
const LOCALE_ROWS: readonly LocaleRow[] = [
  [
    "captcha.loadFailed",
    "人机验证组件未能加载。请关闭广告拦截或代理后重试；若持续失败，请联系管理员。",
    "人機驗證元件未能載入。請關閉廣告攔截或代理後重試；若持續失敗，請聯絡管理員。",
    "The human verification widget could not load. Disable ad blockers or proxies and try again, or contact your administrator.",
  ],
  ["captcha.retry", "重试", "重試", "Retry"],
  [
    "verifyEmail.sentTo",
    "验证邮件已发送至 {{email}}",
    "驗證郵件已發送至 {{email}}",
    "We sent a verification email to {{email}}",
  ],
  [
    "verifyEmail.manualLabel",
    "没收到？输入邮箱地址后可重新发送",
    "沒收到？輸入郵箱地址後可重新發送",
    "Didn't get it? Enter your email to send it again",
  ],
  ["verifyEmail.manualPlaceholder", "m@example.com", "m@example.com", "m@example.com"],
  ["verifyEmail.send", "发送验证邮件", "發送驗證郵件", "Send verification email"],
  [
    "verifyEmail.deliveryUnavailable",
    "邮件投递通道当前不可用，验证邮件可能无法送达。如需完成验证，请联系管理员。",
    "郵件投递通道目前不可用，驗證郵件可能無法送達。如需完成驗證，請聯絡管理員。",
    "Email delivery is unavailable right now, so the verification email may not arrive. Contact support to complete verification.",
  ],
  [
    "changeEmail.confirmationGoesToCurrent",
    "确认邮件会发往你当前的邮箱（不是新邮箱）；点击确认后新邮箱才会生效。",
    "確認郵件會發往您目前的郵箱（不是新郵箱）；點擊確認後新郵箱才會生效。",
    "The confirmation email goes to your current address (not the new one); the new address takes effect only after you confirm.",
  ],
  [
    "changeEmail.sentToCurrent",
    "确认邮件已发往你当前的邮箱 {{email}}；点击确认后，新邮箱 {{newEmail}} 才会生效。",
    "確認郵件已發至您目前的郵箱 {{email}}；點擊確認後，新郵箱 {{newEmail}} 才會生效。",
    "We sent a confirmation email to your current address {{email}}; {{newEmail}} takes effect only after you confirm.",
  ],
  [
    "changeEmail.pending",
    "等待你在当前邮箱确认",
    "等待您在目前郵箱確認",
    "Waiting for confirmation at your current address",
  ],
  ["changeEmail.resend", "重新发送确认邮件", "重新發送確認郵件", "Send confirmation again"],
  [
    "changeEmail.unverifiedNotice",
    "你的邮箱尚未验证，确认邮件将发往新邮箱。",
    "您的郵箱尚未驗證，確認郵件將發至新郵箱。",
    "Your email is not verified yet, so the confirmation goes to the new address.",
  ],
  [
    "changeEmail.unavailable",
    "修改邮箱需要可用的邮件投递通道，当前不可用；如需变更请联系管理员。",
    "修改郵箱需要可用的郵件投递通道，目前不可用；如需變更請聯絡管理員。",
    "Changing email requires a working email delivery channel. Contact support to change it.",
  ],
  [
    "deleteAccount.emailHint",
    "确认邮件已发往 {{email}}。请在发起删除的浏览器中点击链接完成确认——换设备或清除登录后再打开链接会失效。",
    "確認郵件已發至 {{email}}。請在發起刪除的瀏覽器中點擊鏈接完成確認——換裝置或清除登入後再開啟鏈接會失效。",
    "We sent a confirmation email to {{email}}. Open the link in the same browser that requested deletion — it fails on another device or after signing out.",
  ],
  [
    "deleteAccount.oauthOnly",
    "该账号仅使用第三方登录，且当前未开启邮件确认，无法自助删除。如需注销请联系管理员。",
    "此帳戶僅使用第三方登入，且目前未開啟郵件確認，無法自助刪除。如需註銷請聯絡管理員。",
    "This account signs in only with a third-party provider and email confirmation is off, so it cannot be deleted here. Contact support.",
  ],
  [
    "deleteAccount.passwordRequired",
    "请输入当前密码以确认删除。",
    "請輸入目前密碼以確認刪除。",
    "Enter your current password to confirm deletion.",
  ],
  ["accountDeleted.title", "账号已删除", "帳戶已刪除", "Account deleted"],
  [
    "accountDeleted.description",
    "你的账号及其数据已被删除，此操作不可恢复。",
    "您的帳戶及其資料已刪除，此操作不可復原。",
    "Your account and its data have been deleted. This cannot be undone.",
  ],
  [
    "accountDeleted.crossDeviceTitle",
    "在其它设备上打开链接？",
    "在其他裝置開啟鏈接？",
    "Opened the link on another device?",
  ],
  [
    "accountDeleted.crossDeviceDescription",
    "删除确认依赖发起请求时的浏览器会话。若你在另一台设备或无痕窗口打开链接导致确认失败，请回到原浏览器重新发起删除。",
    "刪除確認依賴發起請求時的瀏覽器工作階段。若您在另一台裝置或無痕視窗開啟鏈接導致確認失敗，請回到原瀏覽器重新發起刪除。",
    "Deletion confirmation depends on the browser session that made the request. If it failed in another device or a private window, go back to that browser and request deletion again.",
  ],
  ["accountDeleted.backToSignIn", "返回登录", "返回登入", "Back to sign in"],
  [
    "twoFactor.coverageTitle",
    "两步验证保护哪些登录方式",
    "雙步驗證保護哪些登入方式",
    "What two-factor protects",
  ],
  [
    "twoFactor.coverageBody",
    "两步验证保护「邮箱/用户名/手机号 + 密码」登录。开启后，邮件链接、邮箱/手机验证码、通行密钥（Passkey）与第三方登录在服务端一律阻断，不能再用单因子入口绕过第二因子。",
    "雙步驗證保護「郵箱/用戶名/手機號 + 密碼」登入。開啟後，郵件鏈接、郵箱/手機驗證碼、通行密鑰（Passkey）與第三方登入在服務端一律阻斷，不能再用單因子入口繞過第二因子。",
    "Two-factor protects email/username/phone + password sign-in. Once it is on, magic links, email/phone codes, passkeys, and third-party sign-in are blocked server-side and can no longer bypass the second factor.",
  ],
  [
    "twoFactor.coverageBlockedHint",
    "若你在其它设备使用上述入口被拦截，请改用邮箱 + 密码登录并输入动态验证码；忘记密码可走「忘记密码」。",
    "若您在其他裝置使用上述入口被攔截，請改用郵箱 + 密碼登入並輸入動態驗證碼；忘記密碼可走「忘記密碼」。",
    'If one of those methods is blocked on another device, sign in with email + password and enter your code; use "Forgot password" if you need a new one.',
  ],
  [
    "twoFactor.requiredTitle",
    "管理员要求启用两步验证",
    "管理員要求啟用雙步驗證",
    "Two-factor authentication is required",
  ],
  [
    "twoFactor.requiredBody",
    "在完成绑定前，除安全设置与个人资料外的页面和接口将不可用。请使用验证器 App 扫码并输入动态验证码。",
    "在完成綁定前，除安全設定與個人資料外的頁面與介面將不可用。請使用驗證器 App 掃碼並輸入動態驗證碼。",
    "Until enrollment is complete, pages and APIs other than security settings and your profile are unavailable. Scan with an authenticator app and enter the code.",
  ],
  ["twoFactor.requiredSetup", "立即绑定", "立即綁定", "Set up now"],
  ["metadata.verifyEmail.title", "验证邮箱", "驗證郵箱", "Verify your email"],
  [
    "metadata.verifyEmail.description",
    "请查收邮件中的验证链接以完成注册",
    "請查收郵件中的驗證鏈接以完成註冊",
    "Open the verification link in your email to finish signing up",
  ],
  ["metadata.callback.title", "登录结果", "登入結果", "Sign-in result"],
  [
    "metadata.callback.description",
    "第三方授权与账户关联的结果确认",
    "第三方授權與帳戶關聯的結果確認",
    "Confirm the result of OAuth and account linking",
  ],
  ["metadata.error.title", "认证出错", "認證出錯", "Authentication error"],
  [
    "metadata.error.description",
    "本次认证未能完成，请返回登录页重试",
    "本次認證未能完成，請返回登入頁重試",
    "This authentication step did not complete; return to sign in",
  ],
  ["metadata.redirect.title", "正在跳转", "正在跳轉", "Redirecting"],
  [
    "metadata.redirect.description",
    "完成登录后将回到你原本访问的页面",
    "完成登入後將回到您原本訪問的頁面",
    "You will return to the page you were heading to",
  ],
  ["metadata.signOut.title", "退出登录", "退出登入", "Sign out"],
  [
    "metadata.signOut.description",
    "正在退出当前账号",
    "正在退出目前帳戶",
    "Signing you out of this account",
  ],
  ["metadata.magicLink.title", "邮件登录", "電郵登入", "Email sign-in"],
  [
    "metadata.magicLink.description",
    "输入邮箱，我们将发送一次性登录链接",
    "輸入郵箱，我們將發送一次性登入鏈接",
    "Enter your email and we send a one-time sign-in link",
  ],
  ["metadata.emailOtp.title", "邮箱验证码登录", "郵箱驗證碼登入", "Email code sign-in"],
  [
    "metadata.emailOtp.description",
    "输入邮箱，我们将发送 6 位一次性登录验证码",
    "輸入郵箱，我們將發送 6 位一次性登入驗證碼",
    "Enter your email and we send a 6-digit sign-in code",
  ],
  ["metadata.magicLinkSent.title", "登录链接已发送", "登入鏈接已發送", "Sign-in link sent"],
  [
    "metadata.magicLinkSent.description",
    "请查收邮件中的登录链接",
    "請查收郵件中的登入鏈接",
    "Open the sign-in link in your email",
  ],
  ["metadata.twoFactor.title", "两步验证", "雙步驗證", "Two-factor verification"],
  [
    "metadata.twoFactor.description",
    "输入动态验证码或备用码以完成登录",
    "輸入動態驗證碼或備用碼以完成登入",
    "Enter your authenticator or backup code to finish signing in",
  ],
  ["metadata.acceptInvitation.title", "组织邀请", "組織邀請", "Organization invitation"],
  [
    "metadata.acceptInvitation.description",
    "接受或拒绝加入组织的邀请",
    "接受或拒絕加入組織的邀請",
    "Accept or decline the organization invitation",
  ],
  ["metadata.fallback.title", "认证", "認證", "Authentication"],
  [
    "metadata.fallback.description",
    "请完成当前认证步骤",
    "請完成目前認證步驟",
    "Complete the authentication step to continue",
  ],
  ["profile.bioLabel", "个人简介", "個人簡介", "Bio"],
  [
    "profile.bioTooLong",
    "个人简介最多 {{max}} 字",
    "個人簡介最多 {{max}} 字",
    "Bio must be {{max}} characters or fewer",
  ],
];

/**
 * 按 locale 列组装字典内容。
 *
 * @param offset - 0=zh-CN / 1=zh-HK / 2=en
 * @returns 该 locale 的 key → 文案映射
 */
function buildLocale(offset: 0 | 1 | 2): Record<string, string> {
  return Object.fromEntries(LOCALE_ROWS.map(([key, ...values]) => [key, values[offset]]));
}

const content = {
  key: "auth-flows",
  content: t({
    "zh-CN": buildLocale(0),
    "zh-HK": buildLocale(1),
    en: buildLocale(2),
  }),
} satisfies Dictionary;

export default content;
