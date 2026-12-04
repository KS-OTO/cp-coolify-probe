"use client";

/**
 * 用户详情页展示原语：状态徽章、语义信息卡、OAuth 绑定表。
 *
 * 从 `page.tsx` 拆出以控制单文件体积；页面只保留数据加载与布局组装。
 */
import type { ReactNode } from "react";

import { cn } from "cn";

import EmptyState from "@/components/semantic/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { displayText } from "@/lib/text";

/** OAuth 绑定账号行 */
export interface OAuthAccount {
  providerId: string;
  accountId: string;
  createdAt: string;
}

/**
 * 用户详情页徽章与 OAuth 表消费的字典字段子集。
 *
 * 结构显式声明：字典键改名时此处编译期即报错，不经过 hook 返回类型推断。
 */
export interface UserDetailLabels {
  verified: ReactNode;
  unverified: ReactNode;
  statusBanned: ReactNode;
  statusPendingEmail: ReactNode;
  statusActive: ReactNode;
  twoFactorEnabled: ReactNode;
  twoFactorDisabled: ReactNode;
  mustChangePasswordYes: ReactNode;
  mustChangePasswordNo: ReactNode;
  oauthEmpty: ReactNode;
  colProvider: ReactNode;
  colAccountId: ReactNode;
  colLinkedAt: ReactNode;
}

/** 邮箱验证状态徽章 */
export function renderVerifiedBadge(verified: boolean, content: UserDetailLabels): ReactNode {
  return verified ? (
    <Badge variant="outline" className="gap-1 bg-success/10 font-normal text-success">
      {content.verified}
    </Badge>
  ) : (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      {content.unverified}
    </Badge>
  );
}

/** 账号状态徽章（封禁/正常） */
export function renderBannedBadge(banned: boolean, content: UserDetailLabels): ReactNode {
  return banned ? (
    <Badge variant="outline" className="gap-1 bg-destructive/10 font-normal text-destructive">
      {content.statusBanned}
    </Badge>
  ) : (
    <Badge variant="outline" className="gap-1 bg-success/10 font-normal text-success">
      {content.statusActive}
    </Badge>
  );
}

/**
 * 账号状态徽章（封禁 / 待邮箱验证 / 正常）。
 *
 * better-auth 的 `emailVerified` 是独立字段：未验证邮箱的用户账号可以存在，
 * 但不应显示为“正常”；封禁优先。
 */
export function renderAccountStatusBadge(
  banned: boolean,
  emailVerified: boolean,
  content: UserDetailLabels,
): ReactNode {
  if (banned) {
    return (
      <Badge variant="outline" className="gap-1 bg-destructive/10 font-normal text-destructive">
        {content.statusBanned}
      </Badge>
    );
  }
  if (!emailVerified) {
    return (
      <Badge variant="outline" className="gap-1 bg-warning/10 font-normal text-warning">
        {content.statusPendingEmail}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 bg-success/10 font-normal text-success">
      {content.statusActive}
    </Badge>
  );
}

/** 角色徽章（admin 红 / 其他蓝） */
export function renderRoleBadge(role: string): ReactNode {
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-normal",
        role === "admin" ? "bg-destructive/10 text-destructive" : "bg-info/10 text-info",
      )}
    >
      {role}
    </Badge>
  );
}

/** 两步验证状态徽章 */
export function renderTwoFactorBadge(enabled: boolean, content: UserDetailLabels): ReactNode {
  return enabled ? (
    <Badge variant="outline" className="gap-1 bg-success/10 font-normal text-success">
      {content.twoFactorEnabled}
    </Badge>
  ) : (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      {content.twoFactorDisabled}
    </Badge>
  );
}

/** 首登强制改密状态徽章 */
export function renderMustChangeBadge(required: boolean, content: UserDetailLabels): ReactNode {
  return required ? (
    <Badge variant="outline" className="gap-1 bg-warning/10 font-normal text-warning">
      {content.mustChangePasswordYes}
    </Badge>
  ) : (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      {content.mustChangePasswordNo}
    </Badge>
  );
}

/** 只读信息字段（dt/dd 语义结构；标签/值/网格占位统一）。 */
export function InfoField({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}): ReactNode {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{children}</dd>
    </div>
  );
}

/** 语义分组信息卡（Card + CardHeader + dl 网格）。 */
export function InfoCard({
  title,
  children,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
}): ReactNode {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{children}</dl>
      </CardContent>
    </Card>
  );
}

/** OAuth 账号绑定表 */
export function renderOauthTable(
  accounts: OAuthAccount[],
  content: UserDetailLabels,
  fmtDateTime: (value?: string) => string,
): ReactNode {
  if (accounts.length === 0) {
    return (
      <EmptyState type="empty" fullscreen={false} description={displayText(content.oauthEmpty)} />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{content.colProvider}</TableHead>
          <TableHead>{content.colAccountId}</TableHead>
          <TableHead>{content.colLinkedAt}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((a) => (
          <TableRow key={`${a.providerId}:${a.accountId}`}>
            <TableCell className="font-medium">{a.providerId}</TableCell>
            <TableCell className="max-w-[240px] truncate">{a.accountId}</TableCell>
            <TableCell className="text-muted-foreground">{fmtDateTime(a.createdAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
