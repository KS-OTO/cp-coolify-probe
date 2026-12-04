"use client";

import Link from "next/link";
import { createElement } from "react";

import { getLocalizedUrl } from "intlayer";
import { ChevronRight } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { resolveIcon } from "@/config/icon-registry";

import { type NavMainItem } from "./nav-main.helpers";

export type { NavMainItem } from "./nav-main.helpers";

/** NavMain 的 LucideIcon 类型别名（模板兼容签名） */

/**
 * 单个菜单项渲染（sidebar-08 NavMain 结构）。
 *
 * - 含子项：Collapsible 可折叠组（默认展开）+ ChevronRight 动作，组本身不可点击
 * - 无子项：SidebarMenuButton 链接项（locale 前缀经 getLocalizedUrl）
 *
 * @param props - 菜单项 + 匹配上下文
 */
function NavMenuItem({
  item,
  menuPathname,
  locale,
}: {
  item: NavMainItem;
  menuPathname: string;
  locale: string;
}) {
  const Icon = item.icon ? resolveIcon(item.icon) : null;
  const active = item.url === menuPathname;

  if (item.items?.length) {
    return (
      // 含子项的菜单组：默认全部展开（defaultOpen 恒定），且组本身不可点击
      // （无链接——点击组应只展开/收起；此前可点击导致组路径 404，如「日志审计」）
      <Collapsible asChild defaultOpen>
        <SidebarMenuItem>
          <SidebarMenuButton
            tooltip={item.title}
            isActive={active}
            className="cursor-default"
            onClick={(e) => e.preventDefault()}
          >
            {Icon ? createElement(Icon, { "aria-hidden": true }) : null}
            <span>{item.title}</span>
          </SidebarMenuButton>
          <CollapsibleTrigger asChild>
            <SidebarMenuAction className="data-[state=open]:rotate-90">
              <ChevronRight />
              <span className="sr-only">Toggle</span>
            </SidebarMenuAction>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub>
              {item.items.map((subItem) => (
                <SidebarMenuSubItem key={subItem.url}>
                  <SidebarMenuSubButton asChild isActive={subItem.url === menuPathname}>
                    <Link href={getLocalizedUrl(subItem.url, locale)}>
                      <span>{subItem.title}</span>
                    </Link>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      </Collapsible>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={item.title} isActive={active}>
        <Link href={getLocalizedUrl(item.url, locale)}>
          {Icon ? createElement(Icon, { "aria-hidden": true }) : null}
          <span>{item.title}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * 侧边栏主菜单（shadcn sidebar-08 NavMain 结构——可折叠子菜单）。
 *
 * - 一级项：SidebarMenuButton（点击导航，locale 前缀经 getLocalizedUrl）
 * - 含子项：Collapsible 可折叠 + ChevronRight 动作（当前激活默认展开）
 * - 子项：SidebarMenuSub / SidebarMenuSubButton
 *
 * @param props - 组件属性
 * @param props.items - 菜单项（已翻译/过滤）
 * @param props.menuPathname - 当前路径（无 locale 前缀）
 * @param props.locale - 当前语言
 * @param props.groupLabel - 分组标签（layout 字典）
 * @returns 主菜单分组
 */
export function NavMain({
  items,
  menuPathname,
  locale,
  groupLabel,
}: {
  items: NavMainItem[];
  menuPathname: string;
  locale: string;
  groupLabel?: string;
}) {
  return (
    <SidebarGroup>
      {groupLabel ? <SidebarGroupLabel>{groupLabel}</SidebarGroupLabel> : null}
      <SidebarMenu>
        {items.map((item) => (
          <NavMenuItem key={item.url} item={item} menuPathname={menuPathname} locale={locale} />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
