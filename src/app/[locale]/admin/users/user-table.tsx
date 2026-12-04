"use client";

import { cn } from "cn";
import { useIntlayer } from "next-intlayer";

import { RowActions, type ListColumn } from "@/components/admin/list-layout";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import type { UseAppFormatter } from "@/lib/i18n/use-app-formatter";

/** admin-users 字典类型 */
export type UsersDictionary = ReturnType<typeof useIntlayer<"admin-users">>;

/** 列表行用户投影（adminListUsers 返回项） */
export interface UserItem {
  id: string;
  name: string;
  email: string | null;
  /** 邮箱是否已验证（better-auth `emailVerified`；false=待邮箱验证） */
  emailVerified?: boolean;
  /** Phase 5：手机号（未绑定为 null；管理员列表展示完整号码） */
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  role: string;
  banned: boolean;
  createdAt: string;
  lastLoginMethod: string | null;
  /** A-37：首登强制改密标记（管理员重置/代建号后置位） */
  mustChangePassword: boolean;
  /** 是否存在任一 APP 业务痕迹 */
  hasApp: boolean;
  /** 活跃设备数 */
  activeDevices: number;
  /** 未移除设备数 */
  totalDevices: number;
  /** 防护配置状态 */
  policyStatus: "active" | "archived" | null;
  /** 已授权设备数 */
  consentGranted: number;
  /** 已撤回设备数 */
  consentRevoked: number;
  /** 未表态设备数 */
  consentUnset: number;
  /** 最近认证时间（ISO；从未认证为 null） */
  lastAuthAt: string | null;
}

/** 行选择状态（Set 存选中 ID；表头全选与行内勾选共用） */
export interface UserSelection {
  selectedIds: Set<string>;
  allSelected: boolean;
  toggleRow: (id: string) => void;
  toggleAll: (checked: boolean) => void;
}

/** 用户列表行操作回调 */
export interface UserRowHandlers {
  openDetail: (id: string) => void;
  /** A02：编辑抽屉（姓名 + 角色） */
  openEdit: (user: UserItem) => void;
  openResetModal: (user: UserItem) => void;
  openToggle: (user: UserItem) => void;
  /** A02：以该用户身份进入（impersonation，二次确认） */
  openImpersonate: (user: UserItem) => void;
  /** A02：删除用户（危险操作，二次确认） */
  openDelete: (user: UserItem) => void;
}

/**
 * 用户表格列定义（选择列 + 7 数据列 + 操作列；操作列复用 {@link RowActions}）。
 *
 * 角色/状态徽章按值着色；手机号列展示完整号码 + 验证状态（未绑定为 `—`）；
 * 操作列依次为详情、编辑、重置密码、启用或禁用、以该用户身份进入、删除用户
 * （禁用 / 删除 / 伪装登录属危险或高敏操作，走 destructive 文本色）。
 *
 * @param content - admin-users 字典
 * @param formatDate - 应用时区日期格式化器
 * @param handlers - 行操作回调
 * @param selection - 当前页多选状态（表头全选 + 行内 checkbox）
 * @returns 列定义数组
 */
// oxlint-disable-next-line max-lines-per-function -- 九列同构声明（含多选表头与九项行操作），拆片会把同一行投影的列定义拆散
export function buildUserColumns(
  content: UsersDictionary,
  formatDate: UseAppFormatter["formatDate"],
  handlers: UserRowHandlers,
  selection: UserSelection,
): Array<ListColumn<UserItem>> {
  return [
    {
      key: "select",
      header: (
        <Checkbox
          checked={selection.allSelected}
          aria-label={String(content.selectAll)}
          onCheckedChange={(checked) => selection.toggleAll(checked === true)}
        />
      ),
      cellClassName: "w-10",
      render: (user) => (
        <Checkbox
          checked={selection.selectedIds.has(user.id)}
          aria-label={`${content.colSelect}：${user.name}`}
          onCheckedChange={() => selection.toggleRow(user.id)}
        />
      ),
    },
    {
      key: "name",
      header: content.colName,
      cellClassName: "font-medium",
      render: (user) => (
        <span className="flex items-center gap-2">
          {user.name}
          {user.mustChangePassword ? (
            <Badge variant="outline" className="gap-1 bg-warning/10 font-normal text-warning">
              {content.badgeMustChangePassword}
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      key: "kind",
      header: content.colKind,
      render: (user) => {
        const isStaff = user.role === "admin";
        const label = isStaff
          ? user.hasApp
            ? content.kindBoth
            : content.kindStaff
          : user.hasApp
            ? content.kindApp
            : "—";
        return (
          <Badge variant="outline" className="font-normal">
            {label}
          </Badge>
        );
      },
    },
    {
      key: "email",
      header: content.colEmail,
      cellClassName: "max-w-[240px] truncate text-muted-foreground",
      render: (user) => user.email ?? "-",
    },
    {
      key: "phone",
      header: content.colPhone,
      cellClassName: "font-mono text-muted-foreground",
      render: (user) =>
        user.phoneNumber ? (
          <span className="flex items-center gap-2 whitespace-nowrap">
            {user.phoneNumber}
            <Badge
              variant="outline"
              className={
                user.phoneNumberVerified
                  ? "gap-1 bg-success/10 font-normal text-success"
                  : "gap-1 bg-muted/10 font-normal text-muted-foreground"
              }
            >
              {user.phoneNumberVerified ? content.phoneVerified : content.phoneUnverified}
            </Badge>
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "devices",
      header: content.colDevices,
      cellClassName: "font-mono text-muted-foreground",
      render: (user) =>
        user.totalDevices > 0 ? `${user.activeDevices}/${user.totalDevices}` : "—",
    },
    {
      key: "policy",
      header: content.colPolicy,
      render: (user) =>
        user.policyStatus === "active" ? (
          <Badge variant="outline" className="bg-success/10 font-normal text-success">
            {content.policyActive}
          </Badge>
        ) : user.policyStatus === "archived" ? (
          <Badge variant="outline" className="font-normal text-muted-foreground">
            {content.policyArchived}
          </Badge>
        ) : (
          <span className="text-muted-foreground">{content.policyNone}</span>
        ),
    },
    {
      key: "consent",
      header: content.colConsent,
      cellClassName: "text-xs text-muted-foreground",
      render: (user) =>
        content.consentSummary
          .replace("{granted}", String(user.consentGranted))
          .replace("{revoked}", String(user.consentRevoked))
          .replace("{unset}", String(user.consentUnset)),
    },
    {
      key: "role",
      header: content.colRole,
      render: (user) => (
        <Badge
          variant="outline"
          className={cn(
            "font-normal",
            user.role === "admin" ? "bg-destructive/10 text-destructive" : "bg-info/10 text-info",
          )}
        >
          {user.role}
        </Badge>
      ),
    },
    {
      key: "status",
      header: content.colStatus,
      render: (user) => {
        // 封禁优先；emailVerified 是 better-auth 独立字段，未验证不可显示为“正常”
        if (user.banned) {
          return (
            <Badge
              variant="outline"
              className="gap-1 bg-destructive/10 font-normal text-destructive"
            >
              {content.statusBanned}
            </Badge>
          );
        }
        if (user.emailVerified === false) {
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
      },
    },
    {
      key: "lastLoginMethod",
      header: content.colLastLogin,
      cellClassName: "text-muted-foreground",
      render: (user) => user.lastLoginMethod ?? "-",
    },
    {
      key: "createdAt",
      header: content.colCreatedAt,
      cellClassName: "text-muted-foreground",
      render: (user) =>
        formatDate(new Date(user.createdAt), { dateStyle: "medium", timeStyle: "medium" }),
    },
    {
      key: "actions",
      header: content.colActions,
      align: "right",
      render: (user) => (
        <RowActions
          actions={[
            {
              key: "detail",
              label: content.actionDetail,
              onClick: () => handlers.openDetail(user.id),
            },
            {
              key: "edit",
              label: content.actionEdit,
              onClick: () => handlers.openEdit(user),
            },
            {
              key: "resetPassword",
              label: content.actionResetPassword,
              onClick: () => handlers.openResetModal(user),
            },
            {
              key: "toggleStatus",
              label: user.banned ? content.actionEnable : content.actionDisable,
              destructive: !user.banned,
              onClick: () => handlers.openToggle(user),
            },
            {
              key: "impersonate",
              label: content.actionImpersonate,
              destructive: true,
              onClick: () => handlers.openImpersonate(user),
            },
            {
              key: "delete",
              label: content.actionDeleteUser,
              destructive: true,
              onClick: () => handlers.openDelete(user),
            },
          ]}
        />
      ),
    },
  ];
}
