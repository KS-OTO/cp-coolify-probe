"use client";

import { usePathname } from "next/navigation";
import { useCallback, useMemo } from "react";

import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization";
import { useAuth, useAuthPlugin } from "@better-auth-ui/react";
import {
  useActiveOrganization,
  useListOrganizations,
} from "@better-auth-ui/react/plugins/organization";
import { Briefcase, ChevronsUpDown } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { OrganizationInvitationBadge } from "@/components/auth/organization/organization-invitation-badge";
import { OrganizationSwitcher } from "@/components/auth/organization/organization-switcher";
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenuButton,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import type { LayoutType } from "@/config/types";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { jsonObject } from "@/lib/json";

import { buildNavItems, resolveMenuConfig, resolveRouteConfig } from "./AppSidebar.helpers";
import Logo from "./Logo";
import { NavMain, type NavMainItem } from "./nav-main";
import { NavUser } from "./nav-user";

/**
 * 侧边栏顶部组织切换器触发器（不渲染当前用户头像）。
 *
 * 官方 OrganizationSwitcher 默认在无激活组织时展示 UserView（头像+邮箱），
 * 与底部 NavUser 用户卡重复；此处改为组织图标 + 当前组织名/「组织」文案。
 *
 * 当前组织名以**路由 slug 为准**（A-32：官方 D5 把路由当作组织数据的显式来源）：
 * `organizationPlugin({ slug })` 的三态里 `string` 即 `@slug` 形态，此时用
 * `useListOrganizations`（官方 `/organization/list`）按 slug 命中名称；slug 为
 * `undefined`（无 slug 的组织页）或 `null`（个人路由）时回落到会话的
 * active organization（切换时已由 `setActiveOrganization` 落库，刷新后保持）。
 *
 * @returns DropdownMenuTrigger 包裹的 SidebarMenuButton
 */
function OrganizationSwitcherTrigger() {
  const { authClient } = useAuth<OrganizationAuthClient>();
  const { localization, slug } = useAuthPlugin(organizationPlugin);
  const { data: activeOrganization } = useActiveOrganization(authClient);
  const { data: organizations } = useListOrganizations(authClient);
  const routeOrganization =
    typeof slug === "string"
      ? organizations?.find((organization) => organization.slug === slug)
      : undefined;
  const currentName =
    routeOrganization?.name ?? activeOrganization?.name ?? localization.organizations;
  return (
    <DropdownMenuTrigger asChild>
      <SidebarMenuButton size="lg" data-testid="organization-switcher-trigger">
        <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
          <Briefcase className="size-4" />
        </div>
        <div className="grid flex-1 text-left text-sm leading-tight">
          <span className="truncate font-medium">{currentName}</span>
        </div>
        <ChevronsUpDown className="ml-auto size-4" />
      </SidebarMenuButton>
    </DropdownMenuTrigger>
  );
}

/**
 * AppSidebar 组件属性。
 */
export interface AppSidebarProps {
  /** 布局类型（决定菜单源） */
  layoutType: LayoutType;
  /** 是否为管理员（控制 admin 菜单过滤/入口注入） */
  isAdmin?: boolean;
  /**
   * 服务端算出的可访问权限点集合（P2-10 菜单权限过滤）。
   *
   * 省略表示不按权限点过滤（用户前台等无需细粒度过滤的面）。
   */
  permissions?: readonly string[] | undefined;
}

/**
 * 应用侧边栏（shadcn sidebar-08 完整结构：NavMain 可折叠菜单 + NavSecondary
 * 底部操作（主题/语言）+ NavUser 用户卡）。
 *
 * - 菜单源：adminRouteConfig / dashboardRouteConfig（intlayer 字典驱动文案）
 * - 管理员在用户前台动态注入「管理后台」入口
 * - 图标经 iconRegistry 白名单映射（lucide）
 * - 主题/语言切换移至侧边栏底部（用户要求；顶栏不再承载）
 *
 * @param props - 组件属性
 * @returns 侧边栏元素
 */
export default function AppSidebar({ layoutType, isAdmin = false, permissions }: AppSidebarProps) {
  const pathname = usePathname() ?? "/";
  const { locale } = useLocale();
  const layout = useIntlayer("layout");
  const { state } = useSidebar();

  /** 剥离 locale 前缀后的路径（供菜单匹配） */
  const menuPathname = useMemo(() => {
    const rest = pathname.replace(new RegExp(`^/${locale}(?=/|$)`), "");
    return rest || "/";
  }, [pathname, locale]);

  /**
   * 翻译函数：读取 intlayer 布局字典 key。
   *
   * useIntlayer 返回的节点是 Intlayer React 节点（String 包装/可渲染节点），
   * 不是 primitive string——直接透传会把节点当 React 元素使用（曾作为
   * NavMainItem.title → SidebarMenuButton tooltip 被 spread 到 DOM，产生
   * `$$typeof`/key 泄漏告警，见 docs/bug/bug.txt）。命中字典时取 `.value`
   * 转 primitive string。
   *
   * 缺失 key 必须返回 undefined（而非 ""）：翻译契约是 `string | undefined`，
   * translateRoutes 依赖 `?? route.name` 回退直出文案——返回 "" 会使回退失效，
   * 菜单项渲染为空标题（不可见，线上验收缺陷根因之一）。
   */
  const translate = useCallback(
    (key: string): string | undefined => {
      const node = jsonObject(layout)?.[key];
      if (typeof node === "string") return node;
      const value = jsonObject(node)?.value;
      return typeof value === "string" && value.length > 0 ? value : undefined;
    },
    [layout],
  );

  /** 基础路由配置（菜单与面包屑同源：admin 布局合并内部层导航扩展） */
  const baseConfig = useMemo(() => resolveRouteConfig(layoutType), [layoutType]);

  /** 管理员注入后台入口（用户前台） */
  const resolvedConfig = useMemo(
    () => resolveMenuConfig(layoutType, isAdmin, baseConfig),
    [layoutType, isAdmin, baseConfig],
  );

  /** 翻译 + 过滤 → NavMainItem 列表（P2-10：按可访问权限点过滤菜单项） */
  const navItems = useMemo<NavMainItem[]>(
    () => buildNavItems(resolvedConfig, isAdmin, translate, permissions),
    [resolvedConfig, isAdmin, translate, permissions],
  );

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <Logo collapsed={state === "collapsed"} />
        {/* 租户切换（官方 organization 插件；组织由管理后台创建，故 hideCreate） */}
        {state === "expanded" ? (
          <OrganizationSwitcher
            className="mt-2"
            align="start"
            hideCreate
            trigger={<OrganizationSwitcherTrigger />}
          />
        ) : null}
      </SidebarHeader>
      <SidebarContent>
        {/* A-31：有待处理邀请时顶置提醒（数据源官方 list-user-invitations）；
            组件内部自带 SidebarGroup，无邀请时整组返回 null（不留空 p-2 间距）。
            组织/邀请入口本身在下方主菜单（dashboardRouteConfig）常驻。 */}
        <OrganizationInvitationBadge
          label={translate("nav.dashboard.organizations") ?? "nav.dashboard.organizations"}
          locale={locale}
        />
        <NavMain
          items={navItems}
          menuPathname={menuPathname}
          locale={locale}
          groupLabel={translate("layout.sidebar.nav") ?? ""}
        />
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
