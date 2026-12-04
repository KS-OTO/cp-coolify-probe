/**
 * Captcha 配置常量（客户端/服务端共用；无 server-only 依赖）。
 *
 * 官方 better-auth `captcha` 插件按 **去掉 basePath 的 auth 路径** 匹配
 * （`/sign-in/email` 等）；管理端多选值即此集合。
 */

/** 官方 captcha 支持的端点（相对 `/api/auth` basePath） */
export const CAPTCHA_ENDPOINT_OPTIONS = [
  "/sign-up/email",
  "/sign-in/email",
  "/request-password-reset",
  "/change-password",
  // 1.7 完整路径匹配：新增登录/验证码通道必须在服务端显式登记，否则这些入口无保护
  "/sign-in/username",
  "/sign-in/social",
  "/email-otp/send-verification-otp",
  "/sign-in/email-otp",
  "/email-otp/request-password-reset",
  "/phone-number/send-otp",
  "/phone-number/request-password-reset",
  "/sign-in/phone-number",
] as const;

export type CaptchaEndpoint = (typeof CAPTCHA_ENDPOINT_OPTIONS)[number];

/** 官方默认保护端点（与 better-auth 1.7.14 默认值一致） */
export const DEFAULT_CAPTCHA_ENDPOINTS: readonly CaptchaEndpoint[] = [
  "/sign-up/email",
  "/sign-in/email",
  "/request-password-reset",
];

/**
 * 配置存储键（管理端 Server Action 与服务端读取共用）。
 *
 * `provider` 与 `CAPTCHA_PROVIDERS` 同为单一来源：服务端按此值装配插件，
 * 避免「管理端能选、服务端硬编码」的假配置（审计 F9）。
 */
export const CAPTCHA_SETTING_KEYS = {
  enabled: "security.captcha.enabled",
  provider: "security.captcha.provider",
  siteKey: "security.captcha.site_key",
  secretEncrypted: "security.captcha.secret_encrypted",
  /** 只读响应标记：密文存在，但密文本身永不离开服务端 */
  secretConfigured: "security.captcha.secret_configured",
  endpoints: "security.captcha.endpoints",
} as const;

/** 管理端支持的供应商（当前仅官方 Turnstile provider） */
export const CAPTCHA_PROVIDERS = ["cloudflare-turnstile"] as const;

/** 受支持的供应商类型 */
export type CaptchaProvider = (typeof CAPTCHA_PROVIDERS)[number];

/**
 * Turnstile `action` 值（客户端渲染与服务端 `expectedAction` 必须一致）。
 *
 * @remarks 审计 F7：不校验 `action` 时，同一 site key 下为其他用途签发的 token
 * 可被重放到登录端点；两侧都声明同一 action 后不可跨上下文复用。
 */
export const CAPTCHA_ACTION = "auth";
