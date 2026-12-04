"use client";

import Link from "next/link";

import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization";
import { useAuth, useSession } from "@better-auth-ui/react";
import { useListUserInvitations } from "@better-auth-ui/react/plugins/organization";
import { getLocalizedUrl } from "intlayer";
import { CalendarClock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

/** 官方 organization 设置页路径（organizationPlugin viewPaths.settings.organizations） */
const ORGANIZATIONS_SETTINGS_PATH = "/dashboard/settings/organizations";

/**
 * 待处理组织邀请角标（A-31）。
 *
 * - 数据源只有一个：官方 `GET /organization/list-user-invitations`（返回值已是
 *   `status === "pending"` 的集合），不自造 DAL、不按邮件猜；
 * - 官方端点对**未验证邮箱**的会话返回 FORBIDDEN（`user-invitations.tsx` 同源
 *   门槛），因此未验证时整块不渲染，避免每次挂载打一发必失败的请求；
 * - 无待处理邀请时不占位：入口本身在侧边栏主菜单（`dashboardRouteConfig` 的
 *   `/dashboard/settings/organizations`）常驻，这里只承担「有邀请时提醒」。
 *   整组（SidebarGroup/SidebarMenu）随内容一起返回 null，避免空分组残留
 *   `p-2` 产生 16px 空隙（账户设置页顶部曾多出一条间距）。
 *
 * @param props - 展示文案与语言
 * @returns 角标菜单项或 null
 */
export function OrganizationInvitationBadge({
  label,
  locale,
}: {
  /** 已翻译的入口文案（侧边栏字典 `nav.dashboard.organizations`） */
  label: string;
  /** 当前 locale（intlayer prefix-all 链接用） */
  locale: string;
}) {
  const { authClient } = useAuth<OrganizationAuthClient>();
  const { data: session } = useSession(authClient);
  const emailVerified = session?.user.emailVerified === true;
  const { data: invitations } = useListUserInvitations(authClient, { enabled: emailVerified });

  const pendingCount = invitations?.length ?? 0;
  if (!emailVerified || pendingCount === 0) return null;

  return (
    <SidebarGroup>
      <SidebarMenu>
        <SidebarMenuItem data-testid="organization-invitation-badge">
          <SidebarMenuButton asChild tooltip={label}>
            <Link href={getLocalizedUrl(ORGANIZATIONS_SETTINGS_PATH, locale)}>
              <CalendarClock aria-hidden />
              <span className="flex-1 truncate">{label}</span>
              <Badge variant="destructive">{pendingCount}</Badge>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );
}
