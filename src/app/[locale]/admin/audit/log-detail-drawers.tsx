"use client";

import type { ReactNode } from "react";
/**
 * 操作日志 / 登录日志详情抽屉单一来源。
 *
 * 独立审计页与用户详情页日志卡共用；分组与字段和列定义同源（`log-columns`），
 * 保证表格内外的字段口径一致。
 */

import type { DetailGroup } from "@/components/admin/detail-drawer";
import StatusTag from "@/components/semantic/StatusTag";
import { Badge } from "@/components/ui/badge";
import type { UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { displayText } from "@/lib/text";

import { AuditDetailDrawer } from "./audit-log-page";
import { badgeClassFor, operationStatusClass } from "./log-badges";
import type {
  LoginLogColumnsContent,
  LoginLogItem,
  OperationLogColumnsContent,
  OperationLogItem,
} from "./log-columns";

/** 抽屉内时间格式（应用时区，medium 日期 + short 时间） */
function formatLogTime(createdAt: string, formatDate: UseAppFormatter["formatDate"]): string {
  return formatDate(new Date(createdAt), { dateStyle: "medium", timeStyle: "short" });
}

/**
 * 操作日志详情分组（操作 / 目标 / 请求 / 载荷）。
 *
 * @param content - admin-operation-log 字典字段
 * @param formatDate - 应用时区日期格式化器
 * @returns 详情分组
 */
export function buildOperationGroups(
  content: OperationLogColumnsContent,
  formatDate: UseAppFormatter["formatDate"],
): Array<DetailGroup<OperationLogItem>> {
  return [
    {
      title: content.groupOperation,
      fields: [
        { label: content.colUserId, render: (log) => log.userId, kind: "mono" },
        { label: content.colOperator, render: (log) => log.userName },
        {
          label: content.colType,
          render: (log) => (
            <Badge variant="outline" className={badgeClassFor(log.operationType)}>
              {log.operationType}
            </Badge>
          ),
        },
        {
          label: content.colStatus,
          render: (log) => (
            <Badge variant="outline" className={operationStatusClass(log.status)}>
              {log.status === "error" ? content.statusError : content.statusSuccess}
            </Badge>
          ),
        },
        {
          label: content.colTime,
          render: (log) => formatLogTime(log.createdAt, formatDate),
        },
      ],
    },
    {
      title: content.groupTarget,
      fields: [
        { label: content.colTarget, render: (log) => log.targetResource },
        { label: content.colTargetId, render: (log) => log.targetId, kind: "mono" },
      ],
    },
    {
      title: content.groupRequest,
      fields: [
        { label: content.colIp, render: (log) => log.ip, kind: "mono" },
        { label: content.colRequestId, render: (log) => log.requestId, kind: "mono" },
        { label: content.colActorRole, render: (log) => log.actorRole },
        { label: content.colSource, render: (log) => log.source },
        { label: content.colErrorCode, render: (log) => log.errorCode, kind: "mono" },
      ],
    },
    {
      title: content.groupPayload,
      fields: [
        { label: content.colSummary, render: (log) => log.summary },
        {
          label: content.colMetadata,
          render: (log) => (log.metadata ? JSON.stringify(log.metadata, null, 2) : null),
          kind: "pre",
        },
      ],
    },
  ];
}

/**
 * 登录日志详情分组（账号 / 客户端 / 结果）。
 *
 * @param content - admin-login-log 字典字段
 * @param formatDate - 应用时区日期格式化器
 * @returns 详情分组
 */
export function buildLoginGroups(
  content: LoginLogColumnsContent,
  formatDate: UseAppFormatter["formatDate"],
): Array<DetailGroup<LoginLogItem>> {
  return [
    {
      title: content.groupAccount,
      fields: [
        { label: content.colUserId, render: (log) => log.userId, kind: "mono" },
        { label: content.colEmail, render: (log) => log.email },
      ],
    },
    {
      title: content.groupClient,
      fields: [
        { label: content.colIp, render: (log) => log.ip, kind: "mono" },
        { label: content.colUserAgent, render: (log) => log.userAgent },
      ],
    },
    {
      title: content.groupOutcome,
      fields: [
        {
          label: content.colResult,
          render: (log) =>
            log.result === "success" ? (
              <StatusTag status="success" text={displayText(content.resultSuccess)} />
            ) : (
              <StatusTag status="error" text={displayText(content.resultFailed)} />
            ),
        },
        { label: content.colFailReason, render: (log) => log.failReason },
        {
          label: content.colTime,
          render: (log) => formatLogTime(log.createdAt, formatDate),
        },
      ],
    },
  ];
}

/** 操作日志详情抽屉属性 */
export interface OperationLogDetailDrawerProps {
  /** 抽屉开合 */
  open: boolean;
  /** 开合回调 */
  onOpenChange: (open: boolean) => void;
  /** 当前详情行（null 不渲染字段体） */
  item: OperationLogItem | null;
  /** admin-operation-log 字典字段 */
  content: OperationLogColumnsContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
}

/**
 * 操作日志详情抽屉。
 *
 * @param props - 组件属性
 * @returns 详情抽屉 JSX
 */
export function OperationLogDetailDrawer({
  open,
  onOpenChange,
  item,
  content,
  formatDate,
}: OperationLogDetailDrawerProps): ReactNode {
  return (
    <AuditDetailDrawer<OperationLogItem>
      open={open}
      onOpenChange={onOpenChange}
      item={item}
      groups={buildOperationGroups(content, formatDate)}
    />
  );
}

/** 登录日志详情抽屉属性 */
export interface LoginLogDetailDrawerProps {
  /** 抽屉开合 */
  open: boolean;
  /** 开合回调 */
  onOpenChange: (open: boolean) => void;
  /** 当前详情行（null 不渲染字段体） */
  item: LoginLogItem | null;
  /** admin-login-log 字典字段 */
  content: LoginLogColumnsContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
}

/**
 * 登录日志详情抽屉。
 *
 * @param props - 组件属性
 * @returns 详情抽屉 JSX
 */
export function LoginLogDetailDrawer({
  open,
  onOpenChange,
  item,
  content,
  formatDate,
}: LoginLogDetailDrawerProps): ReactNode {
  return (
    <AuditDetailDrawer<LoginLogItem>
      open={open}
      onOpenChange={onOpenChange}
      item={item}
      groups={buildLoginGroups(content, formatDate)}
    />
  );
}
