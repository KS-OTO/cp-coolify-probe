"use client";

import { useRouter } from "next/navigation";

import { getLocalizedUrl } from "intlayer";
import { useIntlayer, useLocale } from "next-intlayer";

import { buildUserMenuExtensions } from "@/components/auth/user-menu-extensions";
import { ResponsiveUserButton } from "@/components/auth/user/responsive-user-button";
import { Button } from "@/components/ui/button";

import LanguageSwitcher from "./LanguageSwitcher";
import Logo from "./Logo";

/**
 * 公共页面顶部导航栏（shadcn 体系）。
 *
 * 文案由 intlayer 布局字典驱动（语言切换实时生效）：
 * - 首页链接 + 语言切换
 * - 用户区：**单实例** <ResponsiveUserButton />（官方 UserButton 的断点封装；
 *   未登录显示登录/注册菜单项；已登录显示用户信息 + 后台入口 + 设置 + 登出，
 *   经 AuthProvider basePaths 指向 /dashboard/settings 与 /auth/sign-out）
 *
 * v2.2：手写用户下拉菜单迁移至官方 UserButton（better-auth-ui user-button 组件集）。
 *
 * A-78（缺陷收敛）：旧实现在移动/桌面各挂一个 UserButton（`sm:hidden` /
 * `hidden sm:inline-flex`）——重复 `useSession`、双份下拉 DOM，且移动端 icon
 * 实例没传 `links`（后台入口/语言扩展在移动端菜单丢失）。现收敛为恰一个
 * ResponsiveUserButton：断点只切换触发器形态，菜单内容两档一致。
 *
 * A-68（入口去重决策）：API Keys 主入口**只保留侧栏 NavUser 深链**
 * （/dashboard/settings/api-keys）；公共头 UserButton `links` 不注入 API Keys
 * 项，设置页 Tab 由 apiKeyPlugin 承载，避免三处重复。
 *
 * @returns 顶部导航栏组件
 */
export default function PublicHeader() {
  const router = useRouter();
  const { locale } = useLocale();
  const layout = useIntlayer("layout");
  const homeLabel = layout["layout.header.home"];
  const dashboardLabel = layout["layout.header.enterDashboard"];
  const announcementsLabel = layout["layout.header.announcements"];
  /** 按当前语言生成内部链接（避免 cookie 语言与页面语言不一致时跳变） */
  const localized = (path: string) => getLocalizedUrl(path, locale);

  return (
    <header className="flex h-14 items-center justify-between border-b px-3 sm:px-6 md:px-12">
      <Logo />
      <div className="flex items-center gap-1 sm:gap-2">
        <LanguageSwitcher />
        {/* P2-13：公告常驻入口（公共可见页均有入口，公告不再只靠站内通知） */}
        <Button
          variant="ghost"
          className="hidden sm:inline-flex"
          onClick={() => router.push(localized("/announcements"))}
        >
          {announcementsLabel}
        </Button>
        <Button
          variant="ghost"
          className="hidden sm:inline-flex"
          onClick={() => router.push(localized("/"))}
        >
          {homeLabel}
        </Button>
        {/* 单实例用户按钮（A-78）：≤sm 断点渲染 icon 触发器（含 aria-label），
            水合前由 max-sm 守卫类折叠宽度，320/375px 无横向溢出 */}
        <ResponsiveUserButton
          align="end"
          links={[
            { label: dashboardLabel, href: "/dashboard", visibility: "authenticated" },
            ...buildUserMenuExtensions(),
          ]}
        />
      </div>
    </header>
  );
}
