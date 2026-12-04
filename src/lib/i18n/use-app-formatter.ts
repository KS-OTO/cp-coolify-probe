"use client";

/**
 * 应用级格式化 Hook（next-intl `useFormatter` 的薄封装）。
 *
 * locale 与 timeZone 来自 `NextIntlClientProvider` 注入的请求配置，
 * 业务代码无需感知 next-intl v4 的 dateTime / number 命名差异，
 * 统一使用语义化的 formatDate / formatNumber / formatRelativeTime。
 */
import { useMemo } from "react";

import { useFormatter } from "next-intl";
import type { DateTimeFormatOptions, NumberFormatOptions } from "next-intl";

/**
 * 应用级格式化工具集（`useAppFormatter` 的返回值）。
 */
export interface UseAppFormatter {
  /**
   * 按当前 locale 与时区格式化日期/时间。
   *
   * @param value - 待格式化日期（Date 实例或时间戳）
   * @param options - Intl.DateTimeFormat 选项（如 `dateStyle` / `timeZone` 等）
   * @returns 格式化后的日期时间字符串
   */
  formatDate: (value: Date | number, options?: DateTimeFormatOptions) => string;
  /**
   * 按当前 locale 格式化数字（千分位 / 货币 / 百分比等）。
   *
   * @param value - 待格式化数字（number 或 bigint）
   * @param options - Intl.NumberFormat 选项（如 `style: "currency"` 等）
   * @returns 格式化后的数字字符串
   */
  formatNumber: (value: number | bigint, options?: NumberFormatOptions) => string;
  /**
   * 格式化相对时间（如「3 天前」）。
   *
   * 未传 now 时默认取当前时间（next-intl v4 未配置全局 now 时
   * 不传会触发 ENVIRONMENT_FALLBACK 控制台报错，v2.1.1 修复）。
   *
   * @param date - 目标时间点
   * @param now - 参照时间点（省略时取当前时间）
   * @returns 相对时间字符串
   */
  formatRelativeTime: (date: Date | number, now?: number | Date) => string;
}

/**
 * 获取应用级格式化工具（client 端）。
 *
 * 必须在 `NextIntlClientProvider` 内调用；locale 与 timeZone 来自 Provider 注入的请求配置。
 *
 * @example
 * ```tsx
 * const { formatDate } = useAppFormatter();
 * formatDate(user.createdAt, { dateStyle: "medium" }); // 2026年8月4日
 * ```
 * @returns 格式化工具集
 */
export function useAppFormatter(): UseAppFormatter {
  const formatter = useFormatter();

  // useMemo 保持引用稳定：formatter 由 next-intl 记忆化，
  // 避免每次渲染重建闭包导致依赖该对象的 memo 子组件无谓重渲染
  return useMemo(
    () => ({
      formatDate: (value, options) => formatter.dateTime(value, options),
      formatNumber: (value, options) => formatter.number(value, options),
      formatRelativeTime: (date, now) => formatter.relativeTime(date, now ?? new Date()),
    }),
    [formatter],
  );
}
