import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { isValidLocale } from "@/lib/i18n/locales";

/**
 * locale 合法性闸门（issue #74）。
 *
 * 为什么不放在 `[locale]/layout.tsx` 直接抛 `notFound()`：该文件是**根布局**
 * （app 目录无更外层 layout），根布局层抛出时 Next 无外层布局承载 not-found
 * 边界，实测只输出 404 空壳 HTML；`dynamicParams = false` 的路由级 404 亦是
 * 空壳。将校验下沉为布局**内部**的包装组件后，`notFound()` 由
 * `[locale]/not-found.tsx` 边界在完整布局壳内渲染品牌化 404（真实 404 状态码），
 * 与 `announcements/[id]` 等页面级 notFound 同机制。
 *
 * 覆盖面：proxy matcher 有意排除「api* 前缀」与「带点」路径的 locale 协商
 * （保住 /api-docs 守卫，见 src/proxy.ts），这些路径（/api-docx、/foo.bar、
 * /openapi.jso 及任意 `/api-xxx/**` 深路径）会以无效 locale 漏进 `[locale]`
 * 段——此前被静默兜底渲染出 200 兜底页（内容探测/缓存污染面），现一律 404。
 *
 * @param props - 组件属性
 * @param props.locale - **原始** locale 段值（未经兜底；仅用于合法性校验，
 *   404 边界的渲染语言由 layout 兜底后的 Provider 提供）
 * @param props.children - 校验通过时渲染的子树
 * @returns 子树；无效 locale 时抛出 notFound()
 */
export default function LocaleGate({ locale, children }: { locale: string; children: ReactNode }) {
  if (!isValidLocale(locale)) notFound();
  return children;
}
