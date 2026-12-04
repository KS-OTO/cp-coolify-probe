import type { ReactNode } from "react";

import { getIntlayer } from "intlayer";

import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

import { SettingsTabsNav } from "./settings-tabs-nav";

/**
 * U08 设置组布局（设置组子路由）。
 *
 * 侧边栏「个人设置」父项收敛到 `/[locale]/dashboard/settings/**`。
 * 鉴权由父布局（dashboard/layout.tsx）统一守卫，本布局不再重复 getSession
 * （v2.1.1 dev 审计 ARCH-1：消除每请求 2-4 条重复查询）。
 *
 * A-75：本布局渲染统一 Tab 导航（`SettingsTabsNav`），使 account / security /
 * organizations / preferences / api-keys 五段共享同一组 Tab——官方 `Settings`
 * 是 `"use client"`，服务端路由无法向它注入 JSX children，故 Tab 栏落在路由层，
 * 官方视图以 `hideNav` 关闭自带 Tab 栏（避免两组 Tab / 重复路由）。
 *
 * @param props - 布局属性
 * @param props.children - 子页面内容
 * @param props.params - 路由参数
 */
export default async function SettingsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("settings", safeLocale);

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{content.title}</h1>
        <p className="text-sm text-muted-foreground">{content.subtitle}</p>
      </div>
      <SettingsTabsNav />
      {children}
    </div>
  );
}
