"use client";

import type { ReactElement } from "react";

import { cn } from "cn";

import { useIsMobile } from "@/hooks/use-mobile";

import { UserButton, type UserButtonLink, type UserButtonProps } from "./user-button";

/** ResponsiveUserButton 入参：官方 UserButton props（size 由断点推导，不开放） */
export type ResponsiveUserButtonProps = {
  className?: string | undefined;
  align?: "center" | "end" | "start" | undefined;
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  links?: (UserButtonLink | ReactElement)[];
  hideSettings?: boolean;
};

/**
 * SSR/首屏防溢出守卫（缺陷 A-78 溢出回归锁）：
 * `useIsMobile` 水合前恒为 false，移动端首帧会渲染桌面 full-size 触发器
 * （姓名/邮箱 + chevron），320/375px 视口横向溢出旧态复现。该组 max-sm
 * 类把 full-size 触发器在 ≤640px 折叠为图标宽度：文本网格转 sr-only
 * （保留可访问名称）、直接子 svg（chevron）隐藏、按钮收成圆角图标。
 * 水合完成后 size 切换为 "icon"，规则空转无副作用。
 */
const MOBILE_OVERFLOW_GUARD =
  "max-sm:h-9 max-sm:px-0 max-sm:py-0 max-sm:rounded-full max-sm:[&_.grid]:sr-only max-sm:[&>svg]:hidden";

/**
 * 公共头单实例用户按钮（缺陷 A-78）。
 *
 * 旧 PublicHeader 在移动/桌面各挂一个 `<UserButton>`（`sm:hidden` /
 * `hidden sm:inline-flex`）：两份 `useSession` 请求、两份下拉 DOM，且
 * icon 实例没传 `links`——移动端菜单丢失后台入口与语言扩展。
 * 本组件收敛为**恰一个** `UserButton` 实例：
 * - `useIsMobile()` 决定 `size`（icon / default），菜单内容两断点一致；
 * - `align`/`links`/`hideSettings`/`className` 原样透传官方 UserButton；
 * - `MOBILE_OVERFLOW_GUARD` 兜底水合前小屏溢出。
 *
 * @returns 单实例用户按钮
 */
export function ResponsiveUserButton({
  className,
  align,
  side,
  sideOffset,
  links,
  hideSettings,
}: ResponsiveUserButtonProps) {
  const isMobile = useIsMobile();

  const userButtonProps: UserButtonProps = {
    size: isMobile ? "icon" : "default",
    className: cn(className, MOBILE_OVERFLOW_GUARD),
    ...(links !== undefined ? { links } : {}),
    ...(align !== undefined ? { align } : {}),
    ...(side !== undefined ? { side } : {}),
    ...(sideOffset !== undefined ? { sideOffset } : {}),
    ...(hideSettings !== undefined ? { hideSettings } : {}),
  };

  return <UserButton {...userButtonProps} />;
}
