"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";

import { getLocalizedUrl } from "intlayer";
import { useIntlayer, useLocale } from "next-intlayer";

import { AnnouncementBar, type BarAnnouncement } from "@/components/content/announcement-bar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import type { RouteConfig } from "@/config/types";
import { jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

import AppSidebar from "./AppSidebar";
import type { AppSidebarProps } from "./AppSidebar";
import { findRouteTrail, resolveRouteConfig } from "./AppSidebar.helpers";

/** layout 字典类型（面包屑文案） */
type LayoutDictionary = ReturnType<typeof useIntlayer<"layout">>;

/**
 * 顶部面包屑（首页 + 当前路由链）。
 *
 * - 数据驱动：findRouteTrail 匹配链；根节点用布局类型字典名
 * - 末级为 BreadcrumbPage，其余为本地化链接
 *
 * @param props - 路由链 + 字典 + 本地化上下文
 */
function BreadcrumbTrail({
  trail,
  layout,
  locale,
  rootLabel,
  translate,
}: {
  trail: RouteConfig[];
  layout: LayoutDictionary;
  locale: string;
  rootLabel: string;
  translate: (key: string | undefined) => string | undefined;
}) {
  return (
    <Breadcrumb className="hidden md:block">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link href={getLocalizedUrl("/", locale)}>
              {layout["layout.breadcrumb.home"] ?? "首页"}
            </Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        {trail.map((route, index) => {
          const isLast = index === trail.length - 1;
          // 分组节点（routes 非空）本身不是页面：面包屑只展示域标题，不渲染链接
          // （链接到分组路径会 404，如 /admin/audit、/admin/system-group）；
          // 索引 0 是配置根节点（/admin，工作台真实页面），保持可点击。
          const isGroup = index > 0 && Boolean(route.routes?.length);
          // 根节点（布局根路径）使用布局类型字典名
          const label = index === 0 ? rootLabel : (translate(route.name) ?? route.path);
          return (
            <span key={route.path} className="contents">
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                {isLast || isGroup ? (
                  <BreadcrumbPage>{label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link href={getLocalizedUrl(route.path, locale)}>{label}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </span>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

/**
 * SidebarLayout 组件属性。
 */
export interface SidebarLayoutProps extends AppSidebarProps {
  /** 页面子内容 */
  children?: React.ReactNode;
  /** 顶部公告条（服务端取数，null=不展示；公告条降级不应阻断主布局） */
  announcement?: BarAnnouncement | null;
}

/**
 * 侧边栏应用布局（shadcn sidebar-08 完整结构）。
 *
 * - 左侧：AppSidebar（NavMain 可折叠菜单 + NavSecondary 主题/语言切换 + NavUser 用户卡）
 * - 顶部栏（模板 inset 样式）：SidebarTrigger + Separator + 面包屑
 *   （主题切换/用户区已按用户要求移至侧边栏，顶栏仅保留导航与面包屑）
 * - 内容区：children
 *
 * 面包屑（v2.1.1 UI-5）：首页 + 当前路由链（findRouteTrail 数据驱动，
 * 文案来自 layout 字典），补齐 CHANGELOG 声明功能。
 *
 * @param props - 组件属性
 * @returns 应用布局元素
 */
export default function SidebarLayout({
  children,
  layoutType,
  isAdmin = false,
  permissions,
  announcement = null,
}: SidebarLayoutProps) {
  const pathname = usePathname() ?? "/";
  const { locale } = useLocale();
  const layout = useIntlayer("layout");

  /** 剥离 locale 前缀后的路径（供菜单/面包屑匹配） */
  const menuPathname = useMemo(() => {
    const rest = pathname.replace(new RegExp(`^/${locale}(?=/|$)`), "");
    return rest || "/";
  }, [pathname, locale]);

  /** 当前路由链（从根到当前页；与 AppSidebar 菜单同源，含内部层导航扩展） */
  const trail = useMemo(() => {
    const config = resolveRouteConfig(layoutType);
    return findRouteTrail([config], menuPathname);
  }, [layoutType, menuPathname]);

  /** 根节点名称（config 根 path 无 name，按布局类型取布局字典） */
  const rootLabel =
    layoutType === "admin"
      ? (layout["nav.admin.dashboard"] as string)
      : (layout["nav.dashboard.home"] as string);

  /** 翻译路由 name（layout 字典） */
  const translate = (key: string | undefined): string | undefined => {
    if (!key) return undefined;
    const node = jsonObject(layout)?.[key];
    return node === undefined ? key : typeof node === "string" ? node : displayText(node);
  };

  return (
    <SidebarProvider>
      <AppSidebar layoutType={layoutType} isAdmin={isAdmin} permissions={permissions} />
      <SidebarInset>
        <AnnouncementBar announcement={announcement} />
        <header className="flex h-16 shrink-0 items-center gap-2">
          <div className="flex items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
            {trail.length > 0 ? (
              <BreadcrumbTrail
                trail={trail}
                layout={layout}
                locale={locale}
                rootLabel={rootLabel}
                translate={translate}
              />
            ) : null}
          </div>
        </header>
        <main className="flex flex-1 flex-col gap-4 p-4 pt-0 md:p-6 md:pt-0">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
