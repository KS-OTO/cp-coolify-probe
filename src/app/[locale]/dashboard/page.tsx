"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { useQuery } from "@tanstack/react-query";

import { useSession } from "@better-auth-ui/react";
import { getLocalizedUrl } from "intlayer";
import {
  KeyRound,
  LayoutDashboard,
  Megaphone,
  RotateCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { getMyDashboardOverview, getRecentAnnouncements } from "@/actions/dashboard";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth/client";
import { announcementDetailPath } from "@/lib/content/announcement-paths";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

/** 工作台公告项（与 getRecentAnnouncements 返回一致） */
interface DashboardAnnouncement {
  id: string;
  title: string;
  isPinned: boolean;
  createdAt: string;
}

/** 工作台概览 DTO（与 getMyDashboardOverview 返回一致） */
interface DashboardOverview {
  stats: {
    loginCount: number;
    activeSessions: number;
    unreadNotifications: number;
    lastLoginAt: Date | null;
  };
  activities: Array<{
    id: string;
    createdAt: Date;
    result: string;
    failReason: string | null;
  }>;
}

/** dashboard 字典类型 */
type DashboardDictionary = ReturnType<typeof useIntlayer<"dashboard">>;

/** 字典文本取值：键缺失时回退默认文案（与 `??` 语义一致，保留空串） */
function dictText(
  dict: DashboardDictionary,
  key: Extract<keyof DashboardDictionary, string>,
  fallback: string,
): string {
  return dict[key] ?? fallback;
}

/** 会话用户信息（better-auth 客户端 user 类型不含 additionalFields.role，经窄化读取） */
function getUserInfo(
  session:
    | {
        user?: {
          name?: string | null | undefined;
          id?: string | null | undefined;
          role?: string | null | undefined;
        };
      }
    | null
    | undefined,
  defaultUserName: string,
): { userName: string; userId: string; isAdmin: boolean } {
  const user = session?.user;
  return {
    userName: user?.name ?? defaultUserName,
    userId: user?.id ?? "anon",
    isAdmin: user?.role === "admin",
  };
}

/** 统计卡数值区：错误/加载中 "--" / 数据 */
function renderStatValue(
  overviewError: boolean,
  overview: DashboardOverview | undefined,
  pick: (overview: DashboardOverview) => number,
): ReactNode {
  if (overviewError || !overview) return <CardTitle className="text-2xl">--</CardTitle>;
  return <CardTitle className="text-2xl">{pick(overview).toLocaleString()}</CardTitle>;
}

/** 管理后台快捷入口（仅管理员可见） */
function renderAdminShortcut(
  isAdmin: boolean,
  content: DashboardDictionary,
  go: (path: string) => void,
): ReactNode {
  if (!isAdmin) return null;
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => go("/admin")}
      className="flex h-auto items-center justify-start gap-3 p-4 text-left"
    >
      <LayoutDashboard className="size-5 text-primary" aria-hidden="true" />
      <span className="text-sm font-medium">{content.goAdmin}</span>
    </Button>
  );
}

function renderAnnouncementsContent({
  announcements,
  announcementsPending,
  announcementsError,
  content,
  go,
  formatRelativeTime,
}: {
  announcements: DashboardAnnouncement[] | undefined;
  announcementsPending: boolean;
  announcementsError: boolean;
  content: DashboardDictionary;
  go: (path: string) => void;
  formatRelativeTime: (date: Date) => string;
}): ReactNode {
  if (announcementsError) {
    return (
      <EmptyState
        type="error"
        fullscreen={false}
        title={dictText(content, "announcementError", "公告加载失败")}
        description=""
      />
    );
  }
  if (!announcements) {
    if (announcementsPending) {
      return <LoadingState loading error={null} isEmpty={false} skeletonRows={3} />;
    }
    return null;
  }
  if (announcements.length === 0) {
    return (
      <EmptyState
        type="no-result"
        fullscreen={false}
        title={dictText(content, "announcementEmpty", "暂无公告")}
        description=""
      />
    );
  }
  return (
    <ul className="divide-y">
      {announcements.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm transition-colors hover:text-foreground"
            onClick={() => go(announcementDetailPath(item.id))}
          >
            <span className="flex min-w-0 items-center gap-2">
              {item.isPinned ? (
                <Badge variant="secondary" className="shrink-0 text-xs">
                  {content.announcementPinned ?? "置顶"}
                </Badge>
              ) : null}
              <span className="truncate">{item.title}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatRelativeTime(new Date(item.createdAt))}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
function renderActivityContent({
  overview,
  overviewPending,
  overviewError,
  overviewFetching,
  content,
  refetchOverview,
  formatRelativeTime,
}: {
  overview: DashboardOverview | undefined;
  overviewPending: boolean;
  overviewError: boolean;
  overviewFetching: boolean;
  content: DashboardDictionary;
  refetchOverview: () => Promise<unknown>;
  formatRelativeTime: (date: Date) => string;
}): ReactNode {
  if (overviewError) {
    return (
      <EmptyState
        type="error"
        fullscreen={false}
        title={dictText(content, "activityError", "活动加载失败")}
        description=""
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={overviewFetching}
            onClick={() => void refetchOverview()}
          >
            <RotateCw className="size-4" aria-hidden="true" />
            {content.retry ?? "重试"}
          </Button>
        }
      />
    );
  }
  if (!overview) {
    if (overviewPending) {
      return <LoadingState loading error={null} isEmpty={false} skeletonRows={3} />;
    }
    return (
      <EmptyState
        type="no-result"
        fullscreen={false}
        title={dictText(content, "activityEmpty", "暂无活动")}
        description=""
      />
    );
  }
  if (overview.activities.length === 0) {
    return (
      <EmptyState
        type="no-result"
        fullscreen={false}
        title={dictText(content, "activityEmpty", "暂无活动")}
        description=""
      />
    );
  }
  return (
    <ul className="divide-y">
      {overview.activities.map((activity) => (
        <li key={activity.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <span className={activity.result === "success" ? "text-success" : "text-destructive"}>
              {activity.result === "success" ? content.activitySuccess : content.activityFail}
            </span>
            {activity.failReason ? (
              <span className="text-xs text-muted-foreground">{activity.failReason}</span>
            ) : null}
          </span>
          <span className="text-xs text-muted-foreground">
            {formatRelativeTime(new Date(activity.createdAt))}
          </span>
        </li>
      ))}
    </ul>
  );
}
/**
 * 个人主页（U01，shadcn 体系）。
 *
 * Dashboard 首页，展示用户欢迎信息、统计卡片、最近活动和快捷入口。
 * 管理员可见"管理后台"快捷入口。跳转统一走 getLocalizedUrl（防 intlayerProxy
 * 302 硬跳转与语言跳变，v2.1.1 UX-5）。
 *
 * U8 多角色审查：统计卡与最近活动由硬编码假数据改为用户真实数据
 * （getMyDashboardOverview：登录日志/会话/通知，与审计页同源）。
 *
 * 体验审查（2026-08）：手写 useEffect → React Query（query key 以 userId
 * 而非 locale 标识——切语言只重绘文案不重查统计；失败显示可重试错误态，
 * 不再永久骨架/伪空态）。
 *
 * @returns Dashboard 首页 JSX
 */
export default function DashboardPage() {
  const router = useRouter();
  const { locale } = useLocale();
  const { data: session } = useSession(authClient);
  const content = useIntlayer("dashboard");
  const { formatRelativeTime } = useAppFormatter();
  const { userName, userId, isAdmin } = getUserInfo(session, content.defaultUserName);

  // React Query：30min staleTime 会话级缓存（query-client 全局默认），
  // 语言切换不重查；登出后 query 随会话失效
  const {
    data: overview,
    isPending: overviewPending,
    isError: overviewError,
    isFetching: overviewFetching,
    refetch: refetchOverview,
  } = useQuery<DashboardOverview>({
    queryKey: ["dashboard", "overview", userId],
    enabled: Boolean(session?.user),
    queryFn: async () => {
      const result = await getMyDashboardOverview();
      if (!result.ok || !result.data) {
        throw new Error(result.error?.message ?? "load failed");
      }
      return contractInput<DashboardOverview>(result.data);
    },
  });

  const go = (path: string) => router.push(getLocalizedUrl(path, locale));

  /** 最新公告（#8 体验审查：工作台多公告可见；失败降级隐藏——不阻断主流程） */
  const {
    data: announcements,
    isPending: announcementsPending,
    isError: announcementsError,
  } = useQuery<Array<{ id: string; title: string; isPinned: boolean; createdAt: string }>>({
    queryKey: ["dashboard", "announcements", userId],
    enabled: Boolean(session?.user),
    queryFn: async () => {
      const result = await getRecentAnnouncements();
      if (!result.ok || !result.data) {
        throw new Error(result.error?.message ?? "load failed");
      }
      return contractInput<
        Array<{
          id: string;
          title: string;
          isPinned: boolean;
          createdAt: string;
        }>
      >(result.data);
    },
  });

  /**
   * 最近活动区渲染（if/else 分支，避免嵌套三元——OCR 审查 2026-08）。
   * 优先级：错误 > 加载中 > 空 > 列表。
   */

  const quickActions = [
    {
      key: "api-keys",
      label: dictText(content, "goApiKeys", "API Keys"),
      icon: KeyRound,
      href: "/dashboard/settings/api-keys",
    },
    {
      key: "settings",
      label: content.goSettings,
      icon: Settings,
      href: "/dashboard/settings/account",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {dictText(content, "welcome", "").replace("{name}", userName)}
        </h1>
        <p className="text-sm text-muted-foreground">{content.subtitle}</p>
      </div>

      {/* 统计卡（U8：真实数据；加载中显示骨架；失败显示可重试错误） */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{content.statsLogins}</CardDescription>
            {renderStatValue(overviewError, overview, (o) => o.stats.loginCount)}
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{content.statsSessions}</CardDescription>
            {renderStatValue(overviewError, overview, (o) => o.stats.activeSessions)}
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{content.statsNotifications}</CardDescription>
            {renderStatValue(overviewError, overview, (o) => o.stats.unreadNotifications)}
          </CardHeader>
        </Card>
      </div>

      {/* 快捷入口 */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{content.quickActions}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <Button
                key={action.key}
                type="button"
                variant="outline"
                onClick={() => go(action.href)}
                className="flex h-auto items-center justify-start gap-3 p-4 text-left"
              >
                <Icon className="size-5 text-primary" aria-hidden="true" />
                <span className="text-sm font-medium">{action.label}</span>
              </Button>
            );
          })}
          {renderAdminShortcut(isAdmin, content, go)}
          <Button
            type="button"
            variant="outline"
            onClick={() => go("/dashboard/settings/security")}
            className="flex h-auto items-center justify-start gap-3 p-4 text-left"
          >
            <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
            <span className="text-sm font-medium">
              {dictText(content, "goSecurity", "安全设置")}
            </span>
          </Button>
        </CardContent>
      </Card>

      {/* 最近活动（U8：真实登录日志，与审计页同源） */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{content.recentActivity}</CardTitle>
        </CardHeader>
        <CardContent>
          {renderActivityContent({
            overview,
            overviewPending,
            overviewError,
            overviewFetching,
            content,
            refetchOverview,
            formatRelativeTime,
          })}
        </CardContent>
      </Card>

      {/* 最新公告（#8 体验审查：多公告可见，点击进详情；列表页可查看全部） */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="size-4 text-primary" aria-hidden="true" />
            {content.recentAnnouncements}
          </CardTitle>
          {announcements && announcements.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => go("/announcements")}
              className="text-xs text-muted-foreground"
            >
              {content.announcementViewAll}
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {renderAnnouncementsContent({
            announcements,
            announcementsPending,
            announcementsError,
            content,
            go,
            formatRelativeTime,
          })}
        </CardContent>
      </Card>
    </div>
  );
}
