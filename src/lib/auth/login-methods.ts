/**
 * 登录方式开关（管理端 `auth.login_methods`）。
 *
 * 单源值集合同时被服务端能力面、管理端表单与登录页消费：
 * - `password`：邮箱 + 密码登录（better-auth `emailAndPassword`）
 * - `magic_link`：邮件魔法链接（better-auth `magicLink` 插件）
 * - `email_otp`：邮箱验证码（better-auth `emailOTP` 插件）
 *
 * @remarks 默认仅启用邮箱 + 密码；至少保留一种，避免登录页无可用入口。
 */
export const LOGIN_METHOD_VALUES = ["password", "magic_link", "email_otp"] as const;

export type LoginMethod = (typeof LOGIN_METHOD_VALUES)[number];

/** 默认登录方式（服务端未配置时的唯一入口） */
export const DEFAULT_LOGIN_METHODS: readonly LoginMethod[] = ["password"];

/** system_settings 存储键（JSON 数组） */
export const LOGIN_METHODS_SETTING_KEY = "auth.login_methods";

/** 判断字符串是否为受支持的登录方式 */
export function isLoginMethod(value: unknown): value is LoginMethod {
  return typeof value === "string" && (LOGIN_METHOD_VALUES as readonly string[]).includes(value);
}

/**
 * 解析存储值；非法/缺失/空数组回落默认（邮箱 + 密码）。
 *
 * @param raw - `system_settings` 原始字符串（JSON 数组）
 * @returns 去重后的受支持登录方式
 */
export function parseLoginMethods(raw: string | null | undefined): LoginMethod[] {
  if (!raw) return [...DEFAULT_LOGIN_METHODS];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [...DEFAULT_LOGIN_METHODS];
  }
  if (!Array.isArray(parsed)) return [...DEFAULT_LOGIN_METHODS];
  const methods = [...new Set(parsed.filter(isLoginMethod))];
  return methods.length > 0 ? methods : [...DEFAULT_LOGIN_METHODS];
}

/**
 * 序列化为存储值。
 *
 * @param methods - 登录方式集合
 * @returns JSON 数组字符串
 */
export function serializeLoginMethods(methods: readonly LoginMethod[]): string {
  return JSON.stringify([...new Set(methods)]);
}
