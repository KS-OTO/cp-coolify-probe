/**
 * 项目支持的应用语言白名单。
 *
 * - 唯一事实源为 `intlayer.config.ts` 的 `internationalization.locales`；
 *   本文件是客户端侧镜像（服务端/构建产物使用 intlayer 配置），
 *   由 `bun run i18n:validate` 做漂移校验（CI 强制一致）。
 * - 使用字面量联合类型保证 `params.locale` 收窄后可直接用于查找表
 */
export const APP_LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/**
 * 应用语言联合类型。
 */
export type AppLocale = (typeof APP_LOCALES)[number];

/**
 * 应用默认语言（与 intlayer 默认 locale 一致）。
 */
export const DEFAULT_LOCALE: AppLocale = "zh-CN";

/**
 * 校验字符串是否为受支持的应用语言；用于 `[locale]` 动态段守卫。
 *
 * @param value - 待校验的 locale 字符串（通常来自路由参数）
 * @returns 类型谓词；返回 true 时 TS 收窄为 `AppLocale`
 */
export function isValidLocale(value: string): value is AppLocale {
  return (APP_LOCALES as readonly string[]).includes(value);
}
