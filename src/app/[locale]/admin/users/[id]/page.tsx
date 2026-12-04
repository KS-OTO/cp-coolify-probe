"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { getLocalizedUrl } from "intlayer";
import { Copy } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import { adminGetUser } from "@/actions/users";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { userDetailExtraTabs } from "@/extensions/admin-user-tabs";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { asRecord } from "@/lib/json";

import { RolePermissionMatrix } from "./role-permission-matrix";
import { UserActionsCard } from "./user-actions-card";
import { UserLoginLogsCard, UserOperationLogsCard } from "./user-audit-logs";
import {
  InfoCard,
  InfoField,
  renderAccountStatusBadge,
  renderMustChangeBadge,
  renderOauthTable,
  renderRoleBadge,
  renderTwoFactorBadge,
  renderVerifiedBadge,
  type OAuthAccount,
} from "./user-detail-primitives";
import { UserSessionsCard } from "./user-sessions-card";

interface SessionRow {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
}

interface UserDetail {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  /** Phase 5：手机号（管理员详情可见完整号码；未绑定为 null） */
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  image: string | null;
  role: string;
  banned: boolean;
  lastLoginMethod: string | null;
  createdAt: string;
  /** 最后更新时间（better-auth 标准列） */
  updatedAt?: string;
  banReason: string | null;
  /** Phase 3：封禁到期（null = 永久） */
  banExpires?: string | null;
  /** v2.2：外部角色快照与来源（OAuth 登录时写入） */
  externalRole?: string | null;
  externalRoleProvider?: string | null;
  /** U02：个人简介 */
  bio?: string | null;
  /** U04：时区偏好 */
  timezone?: string | null;
  /** U04：语言偏好 */
  locale?: string | null;
  /** twoFactor 插件：是否已启用两步验证 */
  twoFactorEnabled?: boolean;
  /** A-37：首登强制改密标记 */
  mustChangePassword?: boolean;
  oauthAccounts: OAuthAccount[];
  recentSessions: SessionRow[];
  /** P2-11：v1 staff 用户关联的 APP 账号 ID（无关联或查询失败均为 null） */
  appAccountId?: string | null;
}

/** 轻量结构校验：避免 `as UserDetail` 强转绕过响应契约。 */
function isUserDetail(value: unknown): value is UserDetail {
  if (!value || typeof value !== "object") return false;
  const v = asRecord(value);
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    Array.isArray(v.oauthAccounts) &&
    Array.isArray(v.recentSessions)
  );
}

/** 应用 adminGetUser 结果到状态（响应形状不符按数据缺失处理；失败 toast） */
function applyUserResult(
  res: { ok: boolean; data?: unknown; error?: { message?: string } | null },
  cancelled: boolean,
  setUser: (user: UserDetail | null) => void,
  toastError: (message: string) => void,
  loadFailed: string,
): void {
  if (cancelled) return;
  if (res.ok && isUserDetail(res.data)) {
    setUser(res.data);
    return;
  }
  setUser(null);
  if (!res.ok) toastError(res.error?.message ?? loadFailed ?? "加载失败");
}

/**
 * 用户详情页（真实数据驱动）。
 *
 * 布局：顶部概览卡（头像/姓名/邮箱/状态与角色徽章/主要操作）→ 语义分组信息卡
 * （账户标识/联系方式/个人资料/权限与安全/时间线/外部身份与封禁）→ Tabs
 * （OAuth/会话/权限/日志）。响应式：移动端单列，桌面双列，宽屏三列。
 */
export default function UserDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const router = useRouter();
  const { locale } = useLocale();
  const content = useIntlayer("admin-user-detail");
  const { formatDate } = useAppFormatter();
  const [user, setUser] = useState<UserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  // #138：账户操作成功后自增，触发详情重新拉取
  const [refresh, setRefresh] = useState(0);
  // 操作后刷新保留旧数据（无整页骨架闪烁）；ref 门控避免 loading 入 deps 死循环
  const hasLoadedOnce = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!hasLoadedOnce.current) setLoading(true);
      try {
        const res = await adminGetUser(id);
        const denied = !res.ok && res.error?.code === "FORBIDDEN";
        if (!cancelled) setForbidden(denied);
        if (!denied) {
          applyUserResult(
            res,
            cancelled,
            setUser,
            (message) => {
              toast.error(message);
            },
            content.loadFailed,
          );
        }
      } catch {
        // 传输层异常（网络/会话检查抛错），loading 必须复位
        if (!cancelled) {
          toast.error(content.loadFailed ?? "加载失败");
        }
      } finally {
        if (!cancelled) {
          // 复位在 finally 内；守卫仅阻止卸载后写状态（规则误报）。
          // react-doctor-disable-next-line no-loading-flag-reset-outside-finally
          setLoading(false);
          hasLoadedOnce.current = true;
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // content 来自 intlayer 字典缓存（引用稳定）；loading 经 ref 门控读取
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- loading 加入 deps 会形成取数死循环
  }, [id, refresh, content.loadFailed]);

  /** 日期渲染防御：空值/非法值回退占位符，避免 Intl 抛 RangeError */
  const fmtDateTime = (value?: string): string =>
    value ? formatDate(new Date(value), { dateStyle: "medium", timeStyle: "short" }) : "-";

  /** 手机号快速复制（完整号码仅展示在管理员界面，不做日志/审计落库） */
  const handleCopyPhone = async () => {
    if (!user?.phoneNumber) return;
    try {
      await navigator.clipboard.writeText(user.phoneNumber);
      toast.success(content.phoneCopied);
    } catch {
      toast.error(content.copiedFailed);
    }
  };

  if (loading || forbidden || !user) {
    return loading ? (
      <LoadingState loading error={null} isEmpty={false} />
    ) : forbidden ? (
      <EmptyState type="forbidden" />
    ) : (
      <EmptyState type="empty" title={content.userNotFound} />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 顶部概览：身份 + 徽章 + 主要操作 */}
      <Card>
        <CardContent className="flex flex-col gap-5 pt-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <Avatar className="size-14">
                {user.image ? <AvatarImage src={user.image} alt={user.name} /> : null}
                <AvatarFallback>{user.name.slice(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 space-y-1.5">
                <h1 className="truncate text-2xl font-bold tracking-tight">{user.name}</h1>
                <p className="truncate text-sm text-muted-foreground">{user.email ?? "-"}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {renderAccountStatusBadge(user.banned, user.emailVerified, content)}
                  {renderRoleBadge(user.role)}
                </div>
              </div>
            </div>
          </div>
          {/* 主要操作：改角色/禁用·启用/重置密码/强制下线/删除 */}
          <UserActionsCard
            userId={user.id}
            role={user.role}
            banned={user.banned}
            twoFactorEnabled={user.twoFactorEnabled === true}
            onCompleted={() => setRefresh((current) => current + 1)}
            onDeleted={() => router.replace(getLocalizedUrl("/admin/users", locale))}
          />
        </CardContent>
      </Card>

      {/* 语义分组信息：移动端单列，桌面双列，宽屏三列 */}
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <InfoCard title={content.groupIdentity}>
          <InfoField label={content.labelId} className="sm:col-span-2">
            <span className="break-all font-mono text-xs">{user.id}</span>
          </InfoField>
          <InfoField label={content.labelName}>{user.name}</InfoField>
          <InfoField label={content.labelEmail}>{user.email ?? "-"}</InfoField>
          <InfoField label={content.labelEmailVerified}>
            {renderVerifiedBadge(user.emailVerified, content)}
          </InfoField>
          <InfoField label={content.labelAppAccount}>
            {user.appAccountId ? (
              <a
                className="break-all font-mono text-xs text-info underline-offset-2 hover:underline"
                href={getLocalizedUrl(`/admin/app-accounts/${user.appAccountId}`, locale)}
              >
                {user.appAccountId}
              </a>
            ) : (
              <span className="text-muted-foreground">{content.appAccountUnlinked}</span>
            )}
          </InfoField>
        </InfoCard>
        <InfoCard title={content.groupContact}>
          <InfoField label={content.labelPhone}>
            {user.phoneNumber ? (
              <span className="flex items-center gap-1 font-mono">
                {user.phoneNumber}
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={String(content.copyPhone)}
                  onClick={() => void handleCopyPhone()}
                >
                  <Copy className="size-3.5" />
                </Button>
              </span>
            ) : (
              <span className="font-normal text-muted-foreground">{content.phoneUnboundHint}</span>
            )}
          </InfoField>
          <InfoField label={content.labelPhoneVerified}>
            {user.phoneNumber ? renderVerifiedBadge(user.phoneNumberVerified, content) : "—"}
          </InfoField>
        </InfoCard>
        <InfoCard title={content.groupProfile}>
          <InfoField label={content.labelBio} className="sm:col-span-2">
            {user.bio ? <span className="font-normal">{user.bio}</span> : "—"}
          </InfoField>
          <InfoField label={content.labelTimezone}>{user.timezone ?? "—"}</InfoField>
          <InfoField label={content.labelLocale}>{user.locale ?? "—"}</InfoField>
        </InfoCard>
        <InfoCard title={content.groupSecurity}>
          <InfoField label={content.labelRole}>{renderRoleBadge(user.role)}</InfoField>
          <InfoField label={content.labelStatus}>
            {renderAccountStatusBadge(user.banned, user.emailVerified, content)}
          </InfoField>
          <InfoField label={content.labelTwoFactor}>
            {renderTwoFactorBadge(user.twoFactorEnabled === true, content)}
          </InfoField>
          <InfoField label={content.labelMustChangePassword}>
            {renderMustChangeBadge(user.mustChangePassword === true, content)}
          </InfoField>
          <InfoField label={content.labelLastLogin}>{user.lastLoginMethod ?? "-"}</InfoField>
        </InfoCard>
        <InfoCard title={content.groupTimeline}>
          <InfoField label={content.labelCreatedAt}>{fmtDateTime(user.createdAt)}</InfoField>
          <InfoField label={content.labelUpdatedAt}>{fmtDateTime(user.updatedAt)}</InfoField>
        </InfoCard>
        <InfoCard title={content.groupExternal}>
          <InfoField label={content.labelExternalRole}>{user.externalRole ?? "-"}</InfoField>
          <InfoField label={content.labelExternalRoleProvider}>
            {user.externalRoleProvider ?? "-"}
          </InfoField>
          <InfoField label={content.labelBanReason} className="sm:col-span-2">
            {user.banReason ? <span className="font-normal">{user.banReason}</span> : "—"}
          </InfoField>
          <InfoField label={content.labelBanExpires}>
            {user.banned ? (user.banExpires ? fmtDateTime(user.banExpires) : "-") : "-"}
          </InfoField>
        </InfoCard>
      </div>

      <Tabs defaultValue="oauth">
        <TabsList>
          <TabsTrigger value="oauth">
            {content.oauthTab.replace("{count}", String(user.oauthAccounts.length))}
          </TabsTrigger>
          <TabsTrigger value="sessions">
            {content.sessionsTab.replace("{count}", String(user.recentSessions.length))}
          </TabsTrigger>
          <TabsTrigger value="permissions">{content.permissionsTab}</TabsTrigger>
          <TabsTrigger value="login-logs">{content.loginLogsTab}</TabsTrigger>
          <TabsTrigger value="operation-logs">{content.opLogsTab}</TabsTrigger>
          {userDetailExtraTabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="oauth">
          <Card>
            <CardContent className="pt-6">
              {renderOauthTable(user.oauthAccounts, content, fmtDateTime)}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="sessions">
          <UserSessionsCard userId={user.id} />
        </TabsContent>
        <TabsContent value="permissions">
          <RolePermissionMatrix role={user.role} />
        </TabsContent>
        <TabsContent value="login-logs">
          <UserLoginLogsCard userId={user.id} />
        </TabsContent>
        <TabsContent value="operation-logs">
          <UserOperationLogsCard userId={user.id} />
        </TabsContent>
        {userDetailExtraTabs.map((tab) => (
          <TabsContent key={tab.value} value={tab.value}>
            <tab.component userId={user.id} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
