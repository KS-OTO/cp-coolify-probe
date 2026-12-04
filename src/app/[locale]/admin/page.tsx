"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";
import { getLocalizedUrl } from "intlayer";
import {
  Building2,
  FileText,
  Megaphone,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { adminGetDashboardStats } from "@/actions/users";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter, type UseAppFormatter } from "@/lib/i18n/use-app-formatter";

/** admin-dashboard 字典类型 */
type DashboardContent = ReturnType<typeof useIntlayer<"admin-dashboard">>;

interface StatCard {
  title: string;
  value: string;
  icon: typeof Users;
  iconClass: string;
}

/** 快捷入口项 */
interface QuickAction {
  key: string;
  label: string;
  icon: typeof Users;
  href: string;
}

/** 工作台统计 DTO（与 adminGetDashboardStats 返回一致） */
interface DashboardStats {
  userCount: number;
  activeUserCount: number;
  roleCount: number;
  orgCount: number;
  recentUsers: { id: string; name: string; email: string | null; createdAt: string }[];
}

/** 统计卡图标语义色（CSS 变量 token 驱动，随暗色模式反转） */
const ICON_CLASSES = {
  users: "bg-info/10 text-info",
  active: "bg-success/10 text-success",
  roles: "bg-warning/10 text-warning",
  orgs: "bg-primary/10 text-primary",
} as const;

/** 统计卡数据（四项平台计数） */
function buildStatCards(stats: DashboardStats | null, content: DashboardContent): StatCard[] {
  if (!stats) return [];
  return [
    {
      title: content.totalUsers,
      value: stats.userCount.toLocaleString(),
      icon: Users,
      iconClass: ICON_CLASSES.users,
    },
    {
      title: content.activeUsers,
      value: stats.activeUserCount.toLocaleString(),
      icon: Users,
      iconClass: ICON_CLASSES.active,
    },
    {
      title: content.totalRoles,
      value: stats.roleCount.toLocaleString(),
      icon: ShieldCheck,
      iconClass: ICON_CLASSES.roles,
    },
    {
      title: content.totalOrgs,
      value: stats.orgCount.toLocaleString(),
      icon: Building2,
      iconClass: ICON_CLASSES.orgs,
    },
  ];
}

/** 快捷入口（管理后台四模块） */
function buildQuickActions(content: DashboardContent): QuickAction[] {
  return [
    { key: "users", label: content.goUsers, icon: Users, href: "/admin/users" },
    { key: "roles", label: content.goRoles, icon: ShieldCheck, href: "/admin/roles" },
    { key: "orgs", label: content.goOrgs, icon: Building2, href: "/admin/organizations" },
    {
      key: "loginLogs",
      label: content.goLoginLogs,
      icon: ScrollText,
      href: "/admin/audit/login-log",
    },
    {
      key: "operationLogs",
      label: content.goOperationLogs,
      icon: FileText,
      href: "/admin/audit/operation-log",
    },
    {
      key: "appAccounts",
      label: content.goAppAccounts,
      icon: Smartphone,
      href: "/admin/users?kind=app",
    },
    {
      key: "announcements",
      label: content.goAnnouncements,
      icon: Megaphone,
      href: "/admin/content/announcements",
    },
  ];
}

/** 统计卡网格 */
function renderStatCards(statCards: StatCard[]) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {statCards.map((s) => (
        <Card key={s.title}>
          <CardContent className="flex items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">{s.title}</p>
              <p className="text-2xl font-bold tracking-tight">{s.value}</p>
            </div>
            <div
              className={cn(
                "flex size-11 shrink-0 items-center justify-center rounded-lg",
                s.iconClass,
              )}
            >
              <s.icon className="size-5" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** 最近注册用户表 */
function renderRecentUsers(
  stats: DashboardStats,
  content: DashboardContent,
  formatRelativeTime: UseAppFormatter["formatRelativeTime"],
) {
  return (
    <Card>
      <CardContent>
        <h2 className="mb-4 text-base font-semibold">{content.recentUsers}</h2>
        {stats.recentUsers.length === 0 ? (
          <EmptyState type="empty" fullscreen={false} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{content.colUsername}</TableHead>
                <TableHead>{content.colEmail}</TableHead>
                <TableHead>{content.colRegisteredAt}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stats.recentUsers.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-medium">{u.name}</TableCell>
                  <TableCell>{u.email ?? "-"}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatRelativeTime(new Date(u.createdAt))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** 快捷入口卡 */
function renderQuickActions(
  title: string,
  quickActions: QuickAction[],
  onNavigate: (href: string) => void,
) {
  return (
    <Card>
      <CardContent>
        <h2 className="mb-4 text-base font-semibold">{title}</h2>
        <div className="flex flex-wrap gap-2">
          {quickActions.map((a) => (
            <Button key={a.key} variant="outline" onClick={() => onNavigate(a.href)}>
              <a.icon className="size-4" aria-hidden="true" />
              {a.label}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * 管理后台 Dashboard（A01，v2.1.1 真实数据版）。
 *
 * 展示平台真实统计（用户/活跃/角色/组织计数 + 最近注册 Top 5，
 * 经 adminGetDashboardStats 一次性加载），快捷入口走本地化导航。
 *
 * @returns Admin Dashboard JSX
 */
export default function AdminDashboardPage() {
  const router = useRouter();
  const { locale } = useLocale();
  const content = useIntlayer("admin-dashboard");
  const { formatRelativeTime } = useAppFormatter();

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const result = await adminGetDashboardStats();
      if (result.ok && result.data) {
        setStats(contractInput<DashboardStats>(result.data));
      } else {
        setError(true);
      }
    } finally {
      // Loading flag 重置收敛在 finally（异常时避免永久 loading——react-doctor）
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void loadStats();
  }, [loadStats]);

  const statCards = buildStatCards(stats, content);
  const quickActions = buildQuickActions(content);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{content.title}</h1>
      </div>

      {loading ? (
        <LoadingState loading error={null} isEmpty={false} />
      ) : error || !stats ? (
        <LoadingState
          loading={false}
          error={content.loadFailed}
          isEmpty={false}
          onRetry={() => void loadStats()}
        />
      ) : (
        <>
          {renderStatCards(statCards)}
          {renderRecentUsers(stats, content, formatRelativeTime)}
        </>
      )}

      {renderQuickActions(content.quickActions, quickActions, (href) =>
        router.push(getLocalizedUrl(href, locale)),
      )}
    </div>
  );
}
