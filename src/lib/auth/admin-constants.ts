/**
 * admin 插件常量（服务端 `admin()` 与客户端封禁弹窗共用）。
 *
 * @remarks 纯常量模块（无 server-only / better-auth 运行时依赖），可安全被
 * Client Component 导入；服务端 `plugins.ts` 从这里取默认值并装配官方插件。
 */

/** 管理员未填写原因时的默认封禁原因（官方 `defaultBanReason`） */
export const ADMIN_DEFAULT_BAN_REASON = "违反平台使用规范";

/** 默认封禁时长（秒）：7 天（契约 `banExpiresIn` 上限 365 天） */
export const ADMIN_DEFAULT_BAN_EXPIRES_IN = 7 * 24 * 60 * 60;

/** 代登录会话时长（秒）：1 小时（官方默认值显式化，便于审计口径引用） */
export const ADMIN_IMPERSONATION_SESSION_DURATION = 60 * 60;

/**
 * 封禁提示文案（`bannedUserMessage`；官方在会话创建钩子抛 BANNED_USER 时使用）。
 *
 * @remarks 三语常量集中一处，服务端按用户 `locale` 选择；未知 locale 回退英文。
 */
export const ADMIN_BANNED_USER_MESSAGES = {
  "zh-CN": "账号已被封禁，如有疑问请联系客服。",
  "zh-HK": "帳號已被封停，如有疑問請聯絡客服。",
  en: "Your account has been suspended. Contact support if you believe this is a mistake.",
} as const;

/**
 * 按用户 locale 解析封禁提示。
 *
 * @param user - 官方会话钩子传入的用户行（含 additionalFields.locale）
 * @returns 三语提示之一
 */
export function resolveBannedUserMessage(
  user: Record<string, unknown> & { locale?: unknown },
): string {
  const raw = user.locale;
  if (raw === "zh-CN") return ADMIN_BANNED_USER_MESSAGES["zh-CN"];
  if (raw === "zh-HK") return ADMIN_BANNED_USER_MESSAGES["zh-HK"];
  return ADMIN_BANNED_USER_MESSAGES.en;
}
