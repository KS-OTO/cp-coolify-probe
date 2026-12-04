import { t, type Dictionary } from "intlayer";

/**
 * 全局操作反馈字典（成功/失败消息，三语严格一致）。
 *
 * 字典 key：`auth-feedback`（全局唯一）。
 * 消费方：ErrorToaster（mutation 成功/错误 → toast）——错误码经
 * AUTH_ERROR_KEY_MAP 映射到 `error.*` 键；成功按 mutationKey 映射到 `success.*` 键。
 *
 * 安全约定：登录类失败（INVALID_EMAIL_OR_PASSWORD）保持模糊，
 * 不区分「账号不存在/密码错误」（errors.ts §安全）。
 *
 * 结构：三语按行并列（`LOCALE_ROWS`），避免同一组 key 在三个 locale 对象里
 * 重复声明——qlty `similar-code` 判定的是结构重复，而这里只有一份 key 清单。
 */
type LocaleRow = readonly [key: string, zhCN: string, zhHK: string, en: string];

/** 三语并列的字典条目（单一真源） */
const LOCALE_ROWS: readonly LocaleRow[] = [
  ["success.passwordChanged", "密码已更新", "密碼已更新", "Password updated"],
  ["success.profileUpdated", "资料已更新", "資料已更新", "Profile updated"],
  ["success.avatarUpdated", "头像已更新", "頭像已更新", "Avatar updated"],
  [
    "success.twoFactorEnabled",
    "已开启两步验证",
    "已開啟兩步驗證",
    "Two-factor authentication enabled",
  ],
  [
    "success.twoFactorDisabled",
    "已关闭两步验证",
    "已關閉兩步驗證",
    "Two-factor authentication disabled",
  ],
  [
    "success.backupCodesRegenerated",
    "备份码已重新生成",
    "備份碼已重新生成",
    "Backup codes regenerated",
  ],
  ["success.sessionRevoked", "会话已终止", "會話已終止", "Session revoked"],
  ["success.timezoneUpdated", "时区已保存", "時區已儲存", "Timezone saved"],
  ["success.settingsUpdated", "设置已保存", "設定已儲存", "Settings saved"],
  [
    "success.passwordReset",
    "密码重置成功，请使用新密码登录",
    "密碼重設成功，請使用新密碼登入",
    "Password reset successfully. Please sign in with your new password.",
  ],
  [
    "success.passwordResetRequested",
    "如果该邮箱已注册，将收到密码重置邮件",
    "如果該電郵已註冊，將收到密碼重設郵件",
    "If this email is registered, you will receive a password reset email.",
  ],
  [
    "success.verificationEmailSent",
    "如果该邮箱已注册，将收到验证邮件",
    "如果該電郵已註冊，將收到驗證郵件",
    "If this email is registered, you will receive a verification email.",
  ],
  ["error.emailExists", "该邮箱已被注册", "此電郵已被註冊", "This email is already in use"],
  ["error.emailInvalid", "邮箱格式无效", "電郵格式無效", "Invalid email address"],
  [
    "error.passwordMinLength",
    "密码至少 8 位",
    "密碼至少 8 位",
    "Password must be at least 8 characters",
  ],
  ["error.passwordIncorrect", "当前密码不正确", "目前密碼不正確", "Current password is incorrect"],
  [
    "error.passwordTooLong",
    "密码过长（最多 128 位）",
    "密碼過長（最多 128 位）",
    "Password is too long (max 128 characters)",
  ],
  [
    "error.credentialAccountNotFound",
    "当前账号未设置密码，请使用社交登录",
    "目前帳戶未設定密碼，請使用社交登入",
    "No password set for this account, use social sign-in instead",
  ],
  ["error.invalidCredentials", "邮箱或密码错误", "電郵或密碼錯誤", "Invalid email or password"],
  [
    "error.rateLimited",
    "请求过于频繁，请稍后再试",
    "請求過於頻繁，請稍後再試",
    "Too many requests. Please try again later.",
  ],
  [
    "error.passwordMismatch",
    "两次输入的密码不一致",
    "兩次輸入的密碼不一致",
    "Passwords do not match",
  ],
  [
    "error.sessionExpired",
    "会话已过期，请重新登录",
    "會話已過期，請重新登入",
    "Session expired. Please sign in again.",
  ],
  [
    "error.twoFactorSetupRequired",
    "需要先开启两步验证",
    "需要先開啟兩步驗證",
    "Two-factor authentication must be enabled first",
  ],
  [
    "error.socialAccountAlreadyLinked",
    "该社交账号已绑定其他账户",
    "該社交帳戶已綁定其他帳戶",
    "This social account is already linked to another account",
  ],
  [
    "error.bannedUser",
    "账号受限，请联系管理员",
    "帳戶受限，請聯絡管理員",
    "This account is restricted. Please contact support.",
  ],
  [
    "error.passwordCompromised",
    "该密码曾出现在泄露库中，请更换",
    "該密碼曾出現在洩露庫中，請更換",
    "This password appeared in a known data breach. Please choose another one.",
  ],
  [
    "error.captchaRequired",
    "请完成人机验证后再提交",
    "請完成人機驗證後再提交",
    "Please complete the human verification before submitting",
  ],
  [
    "error.captchaFailed",
    "人机验证未通过，请重新验证",
    "人機驗證未通過，請重新驗證",
    "Human verification failed. Please verify again.",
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
  key: "auth-feedback",
  content: t({
    "zh-CN": buildLocale(0),
    "zh-HK": buildLocale(1),
    en: buildLocale(2),
  }),
} satisfies Dictionary;

export default content;
