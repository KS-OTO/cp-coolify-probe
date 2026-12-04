/**
 * src/lib/utils/format.ts
 *
 * 通用格式化工具（基于原生 Intl API）
 *
 * 提供：
 * - `formatCurrency`：货币格式化（CNY / HKD / USD / EUR / JPY / GBP）
 * - `formatDate`：日期格式化（短/中/长/完整/时间/相对时间）
 * - `formatNumber`：数字格式化（含千分位、百分比、紧凑记法）
 * - `formatRelativeTime`：相对时间（如"3 小时前"）
 * - `formatPercent`：百分比格式化
 * - `formatCompactNumber`：紧凑记法（1.2K / 3.4M）
 *
 * 底层全部使用原生 `Intl.NumberFormat` / `Intl.DateTimeFormat` / `Intl.RelativeTimeFormat`，
 * 无需引入任何第三方库，零依赖、体积最小。
 */

import { APP_LOCALES, DEFAULT_LOCALE, type AppLocale } from "@/lib/i18n/locales";

export type { AppLocale } from "@/lib/i18n/locales";

/**
 * 货币代码（ISO 4217）。
 */
export type CurrencyCode = "CNY" | "HKD" | "USD" | "EUR" | "JPY" | "GBP";

/**
 * 日期格式预设。
 */
export type DateFormatPreset = "short" | "medium" | "long" | "full" | "time" | "datetime" | "iso";

/**
 * Locale → 浏览器 BCP 47 字符串映射。
 */
const LOCALE_BCP47: Readonly<Record<AppLocale, string>> = {
  "zh-CN": "zh-CN",
  "zh-HK": "zh-HK",
  en: "en-US",
};

/**
 * 将 AppLocale 转换为 BCP 47 locale 字符串。
 *
 * @param locale - AppLocale
 * @returns BCP 47 locale 字符串
 */
export function toBcp47(locale: AppLocale): string {
  return LOCALE_BCP47[locale];
}

/**
 * Intl formatter 缓存（react-doctor js-hoist-intl）：同 (locale, options) 组合
 * 只构造一次。Intl formatter 不可变，跨调用共享安全；key 序列化忽略
 * undefined 选项（与 Intl 忽略未提供选项的语义一致）。
 */
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();
const numberFormatCache = new Map<string, Intl.NumberFormat>();
const relativeTimeFormatCache = new Map<string, Intl.RelativeTimeFormat>();

function formatCacheKey(locale: string, options: object): string {
  return `${locale}\u0000${JSON.stringify(options)}`;
}

function getDateTimeFormat(bcp: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = formatCacheKey(bcp, options);
  let formatter = dateTimeFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(bcp, options);
    dateTimeFormatCache.set(key, formatter);
  }
  return formatter;
}

function getNumberFormat(bcp: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = formatCacheKey(bcp, options);
  let formatter = numberFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(bcp, options);
    numberFormatCache.set(key, formatter);
  }
  return formatter;
}

function getRelativeTimeFormat(
  bcp: string,
  options: Intl.RelativeTimeFormatOptions,
): Intl.RelativeTimeFormat {
  const key = formatCacheKey(bcp, options);
  let formatter = relativeTimeFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(bcp, options);
    relativeTimeFormatCache.set(key, formatter);
  }
  return formatter;
}

/**
 * 校验字符串是否为受支持的 AppLocale（重导出便于业务代码使用）。
 */
export const isAppLocale = (value: string): value is AppLocale =>
  (APP_LOCALES as readonly string[]).includes(value);

/**
 * 货币格式化选项。
 */
export interface FormatCurrencyOptions {
  /** 目标 locale，默认 zh-CN */
  locale?: AppLocale;
  /** 是否显示货币符号（默认 true） */
  showSymbol?: boolean;
  /** 最小小数位数 */
  minimumFractionDigits?: number;
  /** 最大小数位数 */
  maximumFractionDigits?: number;
}

/**
 * 货币格式化。
 *
 * @example
 * ```ts
 * formatCurrency(1234.5, "CNY", { locale: "zh-CN" })
 * // => "¥1,234.50"
 * formatCurrency(1234.5, "USD", { locale: "en" })
 * // => "$1,234.50"
 * formatCurrency(1234.5, "HKD", { locale: "zh-HK" })
 * // => "HK$1,234.50"
 * ```
 *
 * @param amount - 金额（number 或 bigint 字符串）
 * @param currency - ISO 4217 货币代码
 * @param options - 格式化选项
 * @returns 格式化后的货币字符串
 */
export function formatCurrency(
  amount: number | bigint | string,
  currency: CurrencyCode,
  options: FormatCurrencyOptions = {},
): string {
  const {
    locale = DEFAULT_LOCALE,
    showSymbol = true,
    minimumFractionDigits = 2,
    maximumFractionDigits = 2,
  } = options;
  const value = typeof amount === "string" ? Number(amount) : amount;
  return getNumberFormat(toBcp47(locale), {
    style: showSymbol ? "currency" : "decimal",
    currency,
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(value);
}

/** 日期格式预设与 Intl.DateTimeFormatOptions 的映射 */
const dateFormatPresets: Record<Exclude<DateFormatPreset, "iso">, Intl.DateTimeFormatOptions> = {
  short: { year: "numeric", month: "2-digit", day: "2-digit" },
  medium: { year: "numeric", month: "short", day: "numeric" },
  long: { year: "numeric", month: "long", day: "numeric" },
  full: { year: "numeric", month: "long", day: "numeric", weekday: "long" },
  time: { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
  datetime: {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  },
};

/**
 * 日期格式化。
 *
 * @example
 * ```ts
 * formatDate(new Date(), "short", { locale: "zh-CN" })
 * // => "2026/07/24"
 * formatDate(new Date(), "long", { locale: "en" })
 * // => "July 24, 2026"
 * formatDate(new Date(), "iso")
 * // => "2026-07-24T10:30:00.000Z"
 * ```
 *
 * @param date - Date 对象、时间戳（number）或 ISO 字符串
 * @param preset - 格式预设
 * @param options - 扩展选项
 * @returns 格式化后的日期字符串
 */
export function formatDate(
  date: Date | number | string,
  preset: DateFormatPreset = "medium",
  options: { locale?: AppLocale; timeZone?: string } = {},
): string {
  const { locale = DEFAULT_LOCALE, timeZone } = options;
  const value = toDate(date);

  if (preset === "iso") {
    return value.toISOString();
  }

  const bcp = toBcp47(locale);
  const formatOptions: Intl.DateTimeFormatOptions = {
    ...dateFormatPresets[preset],
    timeZone,
  };
  return getDateTimeFormat(bcp, formatOptions).format(value);
}

/**
 * 数字格式化。
 *
 * @example
 * ```ts
 * formatNumber(1234.567, { locale: "en" })
 * // => "1,234.567"
 * formatNumber(1234.5, { locale: "zh-CN", maximumFractionDigits: 0 })
 * // => "1,235"
 * ```
 *
 * @param value - 数字或字符串
 * @param options - Intl 数字格式化选项
 * @returns 格式化后的数字字符串
 */
export function formatNumber(
  value: number | bigint | string,
  options: Intl.NumberFormatOptions & { locale?: AppLocale } = {},
): string {
  const { locale = DEFAULT_LOCALE, ...intlOptions } = options;
  const num = typeof value === "string" ? Number(value) : value;
  return getNumberFormat(toBcp47(locale), intlOptions).format(num);
}

/**
 * 百分比格式化。
 *
 * @example
 * ```ts
 * formatPercent(0.1234, { locale: "zh-CN" })
 * // => "12.34%"
 * formatPercent(0.1234, { locale: "en", maximumFractionDigits: 0 })
 * // => "12%"
 * ```
 *
 * @param ratio - 比例（0.1234 表示 12.34%）
 * @param options - 选项
 * @returns 格式化后的百分比字符串
 */
export function formatPercent(
  ratio: number,
  options: {
    locale?: AppLocale;
    minimumFractionDigits?: number;
    maximumFractionDigits?: number;
  } = {},
): string {
  const { locale = DEFAULT_LOCALE, minimumFractionDigits, maximumFractionDigits } = options;
  return getNumberFormat(toBcp47(locale), {
    style: "percent",
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(ratio);
}

/**
 * 紧凑记法（1.2K / 3.4M / 1.5B）。
 *
 * @example
 * ```ts
 * formatCompactNumber(1500, { locale: "en" })
 * // => "1.5K"
 * formatCompactNumber(2_500_000, { locale: "zh-CN" })
 * // => "250万"
 * ```
 *
 * @param value - 数字
 * @param options - 选项
 * @returns 紧凑记法字符串
 */
export function formatCompactNumber(
  value: number,
  options: { locale?: AppLocale; maximumFractionDigits?: number } = {},
): string {
  const { locale = DEFAULT_LOCALE, maximumFractionDigits = 1 } = options;
  return getNumberFormat(toBcp47(locale), {
    notation: "compact",
    maximumFractionDigits,
  }).format(value);
}

/**
 * 相对时间格式化（如"3 小时前"）。
 *
 * @example
 * ```ts
 * formatRelativeTime(Date.now() - 3 * 60 * 60 * 1000, "hour", { locale: "zh-CN" })
 * // => "3 小时前"
 * ```
 *
 * @param value - Date、时间戳或日期字符串
 * @param unit - 时间单位（second/minute/hour/day/week/month/year）
 * @param options - 选项
 * @returns 相对时间字符串
 */
export function formatRelativeTime(
  value: Date | number | string,
  unit: Intl.RelativeTimeFormatUnit = "second",
  options: { locale?: AppLocale; numeric?: "always" | "auto" } = {},
): string {
  const { locale = DEFAULT_LOCALE, numeric = "always" } = options;
  const target = toDate(value);
  const now = Date.now();
  const diffMs = target.getTime() - now;
  // 转换为目标单位
  const diff = convertDiffToUnit(diffMs, unit);
  return getRelativeTimeFormat(toBcp47(locale), { numeric }).format(diff, unit);
}

/**
 * 将毫秒差值转换为目标单位的数值。
 *
 * @param diffMs - 毫秒差值
 * @param unit - 目标单位
 * @returns 转换后的数值
 */
function convertDiffToUnit(diffMs: number, unit: Intl.RelativeTimeFormatUnit): number {
  const second = 1000;
  const minute = 60 * second;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  const month = 30 * day;
  const year = 365 * day;
  const quarter = 3 * month;
  const divisors: Record<Intl.RelativeTimeFormatUnit, number> = {
    second,
    seconds: second,
    minute,
    minutes: minute,
    hour,
    hours: hour,
    day,
    days: day,
    week,
    weeks: week,
    month,
    months: month,
    quarter,
    quarters: quarter,
    year,
    years: year,
  };
  return Math.round(diffMs / divisors[unit]);
}

/**
 * 将输入归一化为 `Date` 对象。
 *
 * @param input - Date / 时间戳 / ISO 字符串
 * @returns Date 对象
 * @throws 当输入无法解析时抛出
 */
function toDate(input: Date | number | string): Date {
  if (input instanceof Date) return input;
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError(`Invalid date input: ${String(input)}`);
  }
  return date;
}
