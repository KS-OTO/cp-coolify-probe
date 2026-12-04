/**
 * next-intl 请求级配置。
 *
 * - 仅承担地域化格式化职责：向 `NextIntlClientProvider` 提供 locale、timeZone 与空 messages
 * - 不加载任何翻译 messages（翻译职责归 intlayer；next-intl 运行时要求 messages 键存在）
 * - locale 来自 `requestLocale`（对应 `[locale]` 路由段），校验失败回退默认语言
 */
import { getRequestConfig } from "next-intl/server";

import { DEFAULT_LOCALE, isValidLocale, type AppLocale } from "./locales";

/**
 * 构建 next-intl 请求级配置（纯函数，便于单元测试）。
 *
 * `requestLocale` 可能缺失（页面位于 `[locale]` 段之外）或为非法值
 * （未知路径被 `[locale]` 段当作 catch-all 吞掉），此处统一校验并回退到默认语言；
 * timeZone 优先取环境变量 `DEFAULT_TIME_ZONE`（空白值视为未配置），
 * 未配置时使用 `Asia/Shanghai`；messages 恒为空对象（next-intl 运行时要求
 * 该键存在，翻译职责归 intlayer）。
 *
 * @param params - 请求参数
 * @param params.requestLocale - `[locale]` 路由段解析出的 locale（Promise，可能为 undefined）
 * @returns 请求级配置 `{ locale, timeZone, messages: {} }`
 */
export async function createRequestConfig({
  requestLocale,
}: {
  requestLocale: Promise<string | undefined>;
}): Promise<{ locale: AppLocale; timeZone: string; messages: Record<string, never> }> {
  const requested = await requestLocale;
  const locale =
    typeof requested === "string" && isValidLocale(requested) ? requested : DEFAULT_LOCALE;

  return {
    locale,
    timeZone: process.env.DEFAULT_TIME_ZONE?.trim() || "Asia/Shanghai",
    // next-intl 运行时要求 messages 存在（即使仅用格式化）；翻译职责归 intlayer，故为空
    messages: {},
  };
}

/**
 * next-intl 请求配置（默认导出，供 `next.config.ts` 的 next-intl plugin 消费）。
 *
 * @see https://next-intl.dev/docs/usage/configuration#i18n-request
 */
export default getRequestConfig(createRequestConfig);
