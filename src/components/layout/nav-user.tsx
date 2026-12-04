"use client";

import type { ComponentType, ReactNode } from "react";

import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username";
import { useAuth, useSession } from "@better-auth-ui/react";
import {
  BadgeCheck,
  Building2,
  ChevronsUpDown,
  KeyRound,
  LogIn,
  LogOut,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { buildUserMenuExtensions } from "@/components/auth/user-menu-extensions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { jsonObject } from "@/lib/json";

/** layout 字典类型（侧边栏用户卡文案） */
type LayoutDictionary = ReturnType<typeof useIntlayer<"layout">>;

/** 从会话提取用户展示资料（姓名/邮箱/头像/首字符 fallback） */
function getUserProfile(session: unknown): {
  user: { name?: string | null; email?: string | null; image?: string | null } | undefined;
  userName: string;
  userEmail: string;
  userImage: string;
  avatarFallback: string;
} {
  const rawUser = jsonObject(jsonObject(session)?.user);
  const userName = typeof rawUser?.name === "string" ? rawUser.name : "";
  const userEmail = typeof rawUser?.email === "string" ? rawUser.email : "";
  const userImage = typeof rawUser?.image === "string" ? rawUser.image : "";
  const user = rawUser ? { name: userName, email: userEmail, image: userImage } : undefined;
  const avatarFallback = userName.trim().charAt(0).toUpperCase() || "U";
  return { user, userName, userEmail, userImage, avatarFallback };
}

/** 会话加载中：固定尺寸骨架，禁止闪现未登录菜单 */
function renderSessionSkeleton(): ReactNode {
  return (
    <DropdownMenuLabel className="p-0">
      <div className="flex items-center gap-2 px-1 py-1.5">
        <div className="size-8 motion-safe:animate-pulse rounded-lg bg-muted" />
        <div className="grid flex-1 gap-1">
          <div className="h-3 w-24 motion-safe:animate-pulse rounded bg-muted" />
          <div className="h-2.5 w-32 motion-safe:animate-pulse rounded bg-muted" />
        </div>
      </div>
    </DropdownMenuLabel>
  );
}

/**
 * 渲染官方插件贡献的用户菜单项（`userMenuItems` 槽位）。
 *
 * 与官方 UserButton 同源实现（A-79）：theme 插件的主题切换、multi-session
 * 插件的账号切换等均由插件注册驱动——**新增插件菜单项自动出现**，
 * 本组件不再静态 import ThemeToggleItem / SwitchAccountSubmenu。
 * key 规则与官方一致（`${plugin.id}-${index}`）。
 */
function renderPluginMenuItems(
  plugins: readonly { id: string; userMenuItems?: readonly ComponentType[] }[],
): ReactNode[] {
  return plugins.flatMap((plugin) =>
    (plugin.userMenuItems ?? []).map((Item, index) => (
      <Item key={`${plugin.id}-${index.toString()}`} />
    )),
  );
}

/** 已登录菜单：账户/安全/API Keys/组织 + 语言扩展 + 插件项 + 登出 */
function renderSignedInMenu(
  userName: string,
  userEmail: string,
  userImage: string,
  avatarFallback: string,
  layout: LayoutDictionary,
  go: (to: string) => void,
  signOutPath: string,
  pluginMenuItems: ReactNode[],
): ReactNode {
  return (
    <>
      <DropdownMenuLabel className="p-0 font-normal">
        <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
          <Avatar className="size-8 rounded-lg">
            <AvatarImage src={userImage || undefined} alt={userName} />
            <AvatarFallback className="rounded-lg">{avatarFallback}</AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{userName}</span>
            <span className="truncate text-xs">{userEmail}</span>
          </div>
        </div>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => go("/dashboard/settings/account")}>
          <BadgeCheck />
          {layout["layout.userMenu.account"]}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => go("/dashboard/settings/security")}>
          <ShieldCheck />
          {layout["nav.dashboard.settingsSecurity"]}
        </DropdownMenuItem>
        {/* A-68 入口去重决策：API Keys 深链**仅保留此处一处**（sidebar 用户卡）；
            公共头 ResponsiveUserButton 不注入该项，设置页 Tab 由 apiKeyPlugin
            承载——「设置内一处 + 关键页深链」原则 */}
        <DropdownMenuItem onClick={() => go("/dashboard/settings/api-keys")}>
          <KeyRound />
          {layout["nav.dashboard.settingsApiKeys"]}
        </DropdownMenuItem>
        {/* A-31（W5 需求）：我的组织入口；文案复用 layout 字典既有键
            nav.dashboard.organizations（不新增 key） */}
        <DropdownMenuItem onClick={() => go("/dashboard/settings/organizations")}>
          <Building2 />
          {layout["nav.dashboard.organizations"]}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      {buildUserMenuExtensions()}
      {pluginMenuItems}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => go(signOutPath)} variant="destructive">
        <LogOut />
        {layout["layout.userMenu.logout"]}
      </DropdownMenuItem>
    </>
  );
}

/** 未登录菜单：登录/注册入口（+ 插件项，对齐官方 UserButton 访客态） */
function renderSignedOutMenu(
  layout: LayoutDictionary,
  go: (to: string) => void,
  pluginMenuItems: ReactNode[],
): ReactNode {
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => go("/auth/sign-in")}>
          <LogIn />
          {layout["layout.header.login"]}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => go("/auth/sign-up")}>
          <UserPlus />
          {layout["layout.userMenu.signUp"]}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {pluginMenuItems}
    </>
  );
}

/**
 * 侧边栏用户卡（shadcn sidebar-08 NavUser 结构 + 项目 auth 适配）。
 *
 * 定制点（相对官方 @better-auth-ui 1.7.32 UserButton；差异固化说明——A-79/A-84）：
 * - **不直接用官方 UserButton 包 SidebarMenuButton**：官方组件不开放
 *   trigger 自定义（trigger 内部硬编码 Button/UserView），且本卡需要
 *   ①SidebarMenuButton 触发器（折叠态仅头像，随 sidebar 主题）、
 *   ②会话加载固定尺寸骨架（防闪现未登录菜单）、③登出走官方登出页且
 *   variant="destructive"——故保留自研结构。
 * - **菜单项集合与官方对齐**：业务深链（账户/安全/API Keys/组织）+
 *   `buildUserMenuExtensions()` 语言项 + `plugins.flatMap(p => p.userMenuItems)`
 *   动态插件项（主题切换、账号切换等由插件注册驱动，新增即出现；
 *   官方 UserButton 消费同一槽位，公开页/侧栏行为一致，不再静态硬编码）。
 * - 上游版本：@better-auth-ui 1.7.32；升级时对照其 user-button 的
 *   userMenuItems 渲染与 links 语义复核本文件。
 *
 * 行为：
 * - 已登录：头像/姓名/邮箱 + 账户/安全/API Keys/组织/语言/插件项/登出
 *   （经 AuthProvider navigate 补 locale 前缀；登出后回登录页——issue #73）
 * - 未登录：登录/注册菜单项 + 插件项（官方认证流程入口）
 * - 折叠态（collapsible="icon"）：仅显示头像
 *
 * @returns 用户卡菜单元素
 */
export function NavUser() {
  const { authClient, basePaths, viewPaths, navigate, plugins } = useAuth<UsernameAuthClient>();
  const { data: session, isPending: sessionPending } = useSession(authClient);
  const { isMobile } = useSidebar();
  const layout = useIntlayer("layout");

  const { user, userName, userEmail, userImage, avatarFallback } = getUserProfile(session);
  const go = (to: string) => navigate({ to });
  // issue #73：登出统一走官方登出页（与公开页 UserButton 同路径）——
  // 登出页内 onSuccess/onError 均落登录页；禁止再裸调 signOut()（会话
  // 已销毁却不跳转，用户停留在后台只见「请先登录」toast）
  const signOutPath = `${basePaths.auth}/${viewPaths.auth.signOut}`;
  // A-79：官方插件 userMenuItems 槽位动态渲染（与 UserButton 同源）
  const pluginMenuItems = renderPluginMenuItems(plugins ?? []);

  /** 触发按钮（头像 + 姓名/邮箱；折叠态由 SidebarMenuButton 收敛为图标） */
  const renderTrigger = () => (
    <SidebarMenuButton
      size="lg"
      className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
    >
      <Avatar className="size-8 rounded-lg">
        <AvatarImage src={userImage || undefined} alt={userName} />
        <AvatarFallback className="rounded-lg">{avatarFallback}</AvatarFallback>
      </Avatar>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">
          {user ? userName : layout["layout.header.user"]}
        </span>
        <span className="truncate text-xs">{user ? userEmail : ""}</span>
      </div>
      <ChevronsUpDown className="ml-auto size-4" />
    </SidebarMenuButton>
  );

  /** 下拉内容：会话加载骨架 / 已登录菜单 / 未登录菜单 */
  const renderMenuContent = () => (
    <DropdownMenuContent
      className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
      side={isMobile ? "bottom" : "right"}
      align="end"
      sideOffset={4}
    >
      {sessionPending
        ? // 会话加载中：固定尺寸骨架，禁止闪现未登录菜单（体验审查：
          // 用户按钮区域重复 get-session 时身份区闪烁的根因）
          renderSessionSkeleton()
        : user
          ? renderSignedInMenu(
              userName,
              userEmail,
              userImage,
              avatarFallback,
              layout,
              go,
              signOutPath,
              pluginMenuItems,
            )
          : renderSignedOutMenu(layout, go, pluginMenuItems)}
    </DropdownMenuContent>
  );

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{renderTrigger()}</DropdownMenuTrigger>
          {renderMenuContent()}
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
