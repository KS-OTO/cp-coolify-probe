/**
 * auth 错误映射（BetterFetchError → intlayer 字典文案）。
 *
 * @better-auth-ui/react 的 hooks 统一 `throw: true`：失败以 `BetterFetchError`
 * 拒绝（`status` / `statusText` / `error` 响应体）。本模块把服务端错误码
 * 映射到现有字典 key，替代历史上的后端消息关键字匹配（"已存在"等）。
 *
 * 安全约定：登录类失败不区分具体原因（模糊文案由调用方 fallback 提供），
 * 映射表仅覆盖可安全区分的码（注册冲突、格式校验等）。
 */

/** 错误码 → 字典 key 映射（各 auth 场景字典内查找，缺失时回退调用方 fallback）。 */
const AUTH_ERROR_KEY_MAP = {
  // better-auth 实测响应码（v1.6.26）：重复注册 422
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "emailExists",
  // 旧版本兼容码
  USER_ALREADY_EXISTS: "emailExists",
  INVALID_EMAIL: "emailInvalid",
  PASSWORD_TOO_SHORT: "passwordMinLength",
  // U2 多角色审查：change-password 实测码（update-user.mjs:160-176）
  INVALID_PASSWORD: "passwordIncorrect",
  PASSWORD_TOO_LONG: "passwordTooLong",
  CREDENTIAL_ACCOUNT_NOT_FOUND: "credentialAccountNotFound",
  // 全局反馈审查补全（auth-feedback 字典 error.* 键）
  INVALID_EMAIL_OR_PASSWORD: "invalidCredentials",
  RATE_LIMITED: "rateLimited",
  // 2FA 账号级连续失败锁定（模糊为“尝试过多”，不暴露账号锁定状态/时长）
  ACCOUNT_TEMPORARILY_LOCKED: "rateLimited",
  PASSWORD_MISMATCH: "passwordMismatch",
  SESSION_EXPIRED: "sessionExpired",
  TWO_FACTOR_SETUP_REQUIRED: "twoFactorSetupRequired",
  SOCIAL_ACCOUNT_ALREADY_LINKED: "socialAccountAlreadyLinked",
  // better-auth admin 插件封禁码（A-67）：模糊文案，不泄露封禁原因/时长
  BANNED_USER: "bannedUser",
  // haveIBeenPwned 泄露库拒绝（A-36）：主通道为字段级展示（isPasswordCompromisedError），
  // 此处登记供非表单场景（如管理端）复用同一模糊文案
  PASSWORD_COMPROMISED: "passwordCompromised",
  // 官方 captcha 插件失败码（审计 F5）：必须区分「请求没带 token」与「token 校验失败」，
  // 否则用户只看到通用兜底，无从判断是刷新页面还是换网络/浏览器。
  MISSING_RESPONSE: "captchaRequired",
  VERIFICATION_FAILED: "captchaFailed",
} as const;

/**
 * 类型守卫：code 是否为映射表合法 key。
 *
 * @param code - 服务端错误码
 * @returns 是否可安全索引映射表
 */
function isAuthErrorKey(code: string): code is keyof typeof AUTH_ERROR_KEY_MAP {
  return Object.prototype.hasOwnProperty.call(AUTH_ERROR_KEY_MAP, code);
}

/**
 * v2.2 OAuth 拒绝码（登录类，契约 §4.5）。
 *
 * 这些码只出现在审计日志与判定层内部——OAuth 拒绝的 UI 呈现统一经
 * email_is_missing 302（模糊），ACCOUNT_CONFLICT 场景可附引导文案。
 */
const OAUTH_DENY_CODES = [
  "OAUTH_ROLE_NOT_CONFIGURED",
  "OAUTH_ROLE_DENIED",
  "OAUTH_PROVIDER_CONFIG_INVALID",
  "ACCOUNT_CONFLICT",
  "ROLE_DISABLED",
  "ROLE_NOT_FOUND",
  "USER_DISABLED",
  "email_is_missing",
] as const;

/**
 * OAuth 拒绝码 → 登录页文案（模糊）。
 *
 * @param code - 拒绝码（或 302 URL 的 error 参数）
 * @param content - 登录场景字典（loginDenied / emailConflict）
 * @param fallback - 无映射时的通用文案
 * @returns 展示给用户的文案
 */
export function mapOAuthDenyToLoginMessage(
  code: string | null | undefined,
  content: Record<string, string | undefined>,
  fallback: string,
): string {
  if (!code) return fallback;
  if (code === "ACCOUNT_CONFLICT") {
    return content.emailConflict ?? content.loginDenied ?? fallback;
  }
  if ((OAUTH_DENY_CODES as readonly string[]).includes(code)) {
    return content.loginDenied ?? fallback;
  }
  return fallback;
}

/**
 * 从 BetterFetchError 提取服务端错误码（`error.code`）。
 *
 * @param err - hooks 抛出的错误
 * @returns 错误码字符串；无法识别返回 null
 */
function extractErrorCode(err: unknown): string | null {
  if (err === null || typeof err !== "object") return null;
  if (!("error" in err)) return null;
  const errorBody = err.error;
  if (errorBody === null || typeof errorBody !== "object") return null;
  if (!("code" in errorBody)) return null;
  const code = errorBody.code;
  return typeof code === "string" ? code : null;
}

/**
 * 映射 auth 错误到字典文案。
 *
 * 匹配顺序：错误码精确匹配映射表（且当前场景字典含该 key）→ 调用方 fallback。
 *
 * @remarks
 * 生产消费方现状（A-84）：ErrorToaster 当前走官方 `getAuthErrorMessage`；本函数的
 * 接入由主代理在 `src/components/auth/error-toaster.tsx` 落地（W2 后续），接入前
 * 仅 `errors.test.ts` 消费——保留勿删。
 *
 * @param err - hooks 抛出的错误（BetterFetchError 或任意值）
 * @param content - 当前场景的 intlayer 字典内容（key → 文案）
 * @param fallback - 无映射时的通用文案（如登录失败模糊提示）
 * @returns 展示给用户的文案
 */
export function mapAuthError(
  err: unknown,
  content: Record<string, string | undefined>,
  fallback: string,
): string {
  const code = extractErrorCode(err);
  if (code && isAuthErrorKey(code)) {
    const key = AUTH_ERROR_KEY_MAP[code];
    if (key) {
      const message = content[key];
      if (message) return message;
    }
  }
  return fallback;
}
