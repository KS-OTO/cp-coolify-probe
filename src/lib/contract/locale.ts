/**
 * 语言协商（契约 C-06）。
 *
 * 规则（`#55` 定稿）：
 * - 支持集固定三值：`zh-CN` / `zh-Hant` / `en`，按顺序为回落链；
 * - 别名归一：`zh-TW|zh-HK|zh-MO|zh-Hant → zh-Hant`，`zh|zh-Hans|zh-SG → zh-CN`，
 *   其它 `en-*` → `en`；
 * - **写接口**遇到无法归一的取值 → 调用方映射 `422 EC-55 data.field=locale`；
 * - **读接口**回落 `zh-CN` 且 200，只用响应头 `Content-Language` 表达（`meta` 未启用）。
 *
 * @remarks 本模块零外部依赖，可直接 `bun test` 运行。
 */

/** 支持的语言（顺序即回落链） */
export const SUPPORTED_LOCALES = ["zh-CN", "zh-Hant", "en"] as const;

/** 支持的语言类型 */
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** 回落默认语言 */
export const DEFAULT_LOCALE: SupportedLocale = "zh-CN";

/** 别名表（键一律小写，匹配前先小写归一） */
const LOCALE_ALIASES: ReadonlyMap<string, SupportedLocale> = new Map([
  ["zh", "zh-CN"],
  ["zh-cn", "zh-CN"],
  ["zh-hans", "zh-CN"],
  ["zh-sg", "zh-CN"],
  ["zh-tw", "zh-Hant"],
  ["zh-hk", "zh-Hant"],
  ["zh-mo", "zh-Hant"],
  ["zh-hant", "zh-Hant"],
  ["en", "en"],
  ["en-us", "en"],
  ["en-gb", "en"],
  ["en-au", "en"],
  ["en-ca", "en"],
]);

/** 归一结果 */
export interface LocaleResolution {
  /** 归一后的受支持语言 */
  locale: SupportedLocale;
  /** 输入是否被识别（false = 走了回落） */
  matched: boolean;
}

/**
 * 归一单个语言标签。
 *
 * @param input - 客户端传入的标签（可为 null/空）
 * @returns 归一结果（无法识别时回落 `zh-CN` 且 `matched=false`）
 */
export function resolveLocale(input: string | null | undefined): LocaleResolution {
  const raw = input?.trim();
  if (!raw) return { locale: DEFAULT_LOCALE, matched: false };
  const hit = LOCALE_ALIASES.get(raw.toLowerCase());
  if (hit) return { locale: hit, matched: true };
  // `fr-CA-u-nu-latn` 这类带扩展子标签的，只取主语言-地区两段再试一次
  const primary = raw.split("-").slice(0, 2).join("-").toLowerCase();
  const primaryHit = LOCALE_ALIASES.get(primary);
  if (primaryHit) return { locale: primaryHit, matched: true };
  const language = raw.split("-")[0]?.toLowerCase() ?? "";
  const languageHit = LOCALE_ALIASES.get(language);
  if (languageHit) return { locale: languageHit, matched: true };
  return { locale: DEFAULT_LOCALE, matched: false };
}

/** `Accept-Language` 单条目 */
export interface LanguagePreference {
  /** 语言标签原文 */
  tag: string;
  /** 权重 0~1 */
  quality: number;
}

/**
 * 解析 `Accept-Language`（RFC 9110 §12.5.4）。
 *
 * @param header - 头值（可为 null）
 * @returns 按权重降序的偏好列表（`q=0` 的条目被丢弃）
 */
export function parseAcceptLanguage(header: string | null | undefined): LanguagePreference[] {
  if (!header) return [];
  const items: LanguagePreference[] = [];
  for (const part of header.split(",")) {
    const [tagPart, ...params] = part.split(";");
    const tag = tagPart?.trim();
    if (!tag) continue;
    let quality = 1;
    for (const param of params) {
      const [key, value] = param.split("=");
      if (key?.trim().toLowerCase() === "q") {
        const parsed = Number(value);
        quality = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : 0;
      }
    }
    if (quality > 0) items.push({ tag, quality });
  }
  // 稳定排序：权重相同时保持头部原顺序
  return items
    .map((item, index) => ({ item, index }))
    .toSorted((a, b) => b.item.quality - a.item.quality || a.index - b.index)
    .map(({ item }) => item);
}

/**
 * 按 `Accept-Language` 协商（读接口用）。
 *
 * @param header - 请求头
 * @returns 协商结果；无任何匹配时回落 `zh-CN` 且 `matched=false`
 */
export function negotiateLocale(header: string | null | undefined): LocaleResolution {
  for (const preference of parseAcceptLanguage(header)) {
    const resolution = resolveLocale(preference.tag);
    if (resolution.matched) return resolution;
  }
  return { locale: DEFAULT_LOCALE, matched: false };
}

/**
 * 响应头 `Content-Language` 取值（读接口必须携带）。
 *
 * @param locale - 归一后的语言
 * @returns 头值
 */
export function contentLanguage(locale: SupportedLocale): string {
  return locale;
}
