"use client";

import type { ReactNode } from "react";
/**
 * 操作日志 / 登录日志的列表列定义单一来源。
 *
 * 独立审计页（A09/A10）与用户详情页日志卡共用本模块，保证字段、列顺序与徽章
 * 配色完全一致；详情抽屉见 `log-detail-drawers`。文案仍由各消费方传入对应字典，
 * 避免复制字段定义。
 */

import { adminListLoginLogs, adminListOperationLogs } from "@/actions/audit";
import type { ListColumn } from "@/components/admin/list-layout";
import StatusTag from "@/components/semantic/StatusTag";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { displayText } from "@/lib/text";

import { AUDIT_PAGE_SIZE, fetchAuditPage, timeColumn, type AuditPageData } from "./audit-log-page";
import { badgeClassFor, operationStatusClass, type OperationLogStatus } from "./log-badges";

/** 操作日志行（operationLogSchema 投影） */
export interface OperationLogItem {
  id: string;
  userId: string | null;
  userName: string | null;
  operationType: string;
  targetResource: string | null;
  targetId: string | null;
  summary: string | null;
  ip: string | null;
  requestId: string | null;
  actorRole: string | null;
  status: OperationLogStatus;
  errorCode: string | null;
  metadata: Record<string, unknown> | null;
  source: string;
  createdAt: string;
}

/** 登录日志行（loginLogSchema 投影） */
export interface LoginLogItem {
  id: string;
  userId: string | null;
  email: string | null;
  ip: string | null;
  userAgent: string | null;
  result: string;
  failReason: string | null;
  createdAt: string;
}

/** 历史词表（distinctTypes 未返回时的兜底；兼容存量部署） */
export const LEGACY_OPERATION_TYPES = ["CREATE", "UPDATE", "DELETE", "LOGIN", "LOGOUT", "REVOKE"];

/**
 * 操作日志列定义消费的 admin-operation-log 字典字段（字典节点均可渲染）。
 *
 * 结构显式声明：字典键改名时此处编译期即报错，不经过 hook 返回类型推断。
 */
export interface OperationLogColumnsContent {
  colUserId: ReactNode;
  colOperator: ReactNode;
  colType: ReactNode;
  colStatus: ReactNode;
  colTarget: ReactNode;
  colSummary: ReactNode;
  colIp: ReactNode;
  colTime: ReactNode;
  statusSuccess: ReactNode;
  statusError: ReactNode;
  groupOperation: ReactNode;
  groupTarget: ReactNode;
  groupRequest: ReactNode;
  groupPayload: ReactNode;
  colTargetId: ReactNode;
  colRequestId: ReactNode;
  colActorRole: ReactNode;
  colSource: ReactNode;
  colErrorCode: ReactNode;
  colMetadata: ReactNode;
}

/** 登录日志列定义消费的 admin-login-log 字典字段（字典节点均可渲染）。 */
export interface LoginLogColumnsContent {
  colUserId: ReactNode;
  colEmail: ReactNode;
  colIp: ReactNode;
  colUserAgent: ReactNode;
  colResult: ReactNode;
  resultSuccess: ReactNode;
  resultFailed: ReactNode;
  colFailReason: ReactNode;
  colTime: ReactNode;
  groupAccount: ReactNode;
  groupClient: ReactNode;
  groupOutcome: ReactNode;
}

/** 用户详情日志卡每页条数（Tab 内紧凑列表） */
export const USER_LOG_PAGE_SIZE = 10;

/**
 * 拉取操作日志页数据（userId 精确匹配，由 Server Action 支持）。
 *
 * @param page - 页码（从 1 开始）
 * @param userId - 用户 ID（空串表示不按用户过滤）
 * @param failureText - 失败提示文案（页面字典 `admin-pages.queryFailed`）
 * @param pageSize - 每页条数（默认独立审计页口径）
 * @returns 一页数据；失败为 null
 */
export function fetchOperationLogs(
  page: number,
  userId: string,
  failureText: string,
  pageSize: number = AUDIT_PAGE_SIZE,
): Promise<AuditPageData<OperationLogItem> | null> {
  return fetchAuditPage<OperationLogItem>(
    () =>
      adminListOperationLogs({
        page,
        pageSize,
        userId: userId || undefined,
      }),
    failureText,
  );
}

/**
 * 拉取登录日志页数据（userId 精确匹配，由 Server Action 支持）。
 *
 * @param page - 页码（从 1 开始）
 * @param userId - 用户 ID（空串表示不按用户过滤）
 * @param failureText - 失败提示文案（页面字典 `admin-pages.queryFailed`）
 * @param pageSize - 每页条数（默认独立审计页口径）
 * @returns 一页数据；失败为 null
 */
export function fetchLoginLogs(
  page: number,
  userId: string,
  failureText: string,
  pageSize: number = AUDIT_PAGE_SIZE,
): Promise<AuditPageData<LoginLogItem> | null> {
  return fetchAuditPage<LoginLogItem>(
    () =>
      adminListLoginLogs({
        page,
        pageSize,
        userId: userId || undefined,
      }),
    failureText,
  );
}

/** 操作日志列定义参数 */
export interface OperationLogColumnsOptions {
  /** admin-operation-log 字典字段 */
  content: OperationLogColumnsContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 「详情」按钮文案（admin-pages.detail，共享键） */
  detailLabel: ReactNode;
  /** 行内「详情」回调 */
  onDetail: (row: OperationLogItem) => void;
  /**
   * 动作标签解析器（P2-16）：`user.update` → 「用户 · 更新」。
   * 缺省时展示原始动作串（兼容未接入词表的调用点）。
   */
  actionLabel?: ((action: string) => string) | undefined;
}

/**
 * 操作日志列定义（7 数据列 + 详情操作列）。
 *
 * @param options - 列定义参数
 * @returns 列定义数组
 */
export function buildOperationLogColumns({
  content,
  formatDate,
  detailLabel,
  onDetail,
  actionLabel,
}: OperationLogColumnsOptions): Array<ListColumn<OperationLogItem>> {
  const labelAction = actionLabel ?? ((action: string) => action);
  return [
    {
      key: "userId",
      header: content.colUserId,
      cellClassName: "font-mono text-xs",
      render: (log) => log.userId ?? "-",
    },
    {
      key: "userName",
      header: content.colOperator,
      render: (log) => log.userName ?? "-",
    },
    {
      key: "type",
      header: content.colType,
      render: (log) => (
        <Badge variant="outline" className={badgeClassFor(log.operationType)}>
          {labelAction(log.operationType)}
        </Badge>
      ),
    },
    {
      key: "status",
      header: content.colStatus,
      render: (log) => (
        <Badge variant="outline" className={operationStatusClass(log.status)}>
          {log.status === "error" ? content.statusError : content.statusSuccess}
        </Badge>
      ),
    },
    {
      key: "targetResource",
      header: content.colTarget,
      cellClassName: "text-sm text-muted-foreground",
      render: (log) => log.targetResource ?? "-",
    },
    {
      key: "summary",
      header: content.colSummary,
      cellClassName: "max-w-56 truncate text-sm text-muted-foreground",
      render: (log) => log.summary ?? "-",
    },
    {
      key: "ip",
      header: content.colIp,
      cellClassName: "font-mono text-xs",
      render: (log) => log.ip ?? "-",
    },
    timeColumn<OperationLogItem>(content.colTime, formatDate),
    {
      key: "detail",
      header: detailLabel,
      render: (log) => (
        <Button variant="ghost" size="sm" onClick={() => onDetail(log)}>
          {detailLabel}
        </Button>
      ),
    },
  ];
}

/** 登录日志列定义参数 */
export interface LoginLogColumnsOptions {
  /** admin-login-log 字典字段 */
  content: LoginLogColumnsContent;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 「详情」按钮文案（admin-pages.detail，共享键） */
  detailLabel: ReactNode;
  /** 行内「详情」回调 */
  onDetail: (row: LoginLogItem) => void;
}

/**
 * 登录日志列定义（7 数据列 + 详情操作列）。
 *
 * @param options - 列定义参数
 * @returns 列定义数组
 */
export function buildLoginLogColumns({
  content,
  formatDate,
  detailLabel,
  onDetail,
}: LoginLogColumnsOptions): Array<ListColumn<LoginLogItem>> {
  return [
    {
      key: "userId",
      header: content.colUserId,
      cellClassName: "font-mono text-xs",
      render: (log) => log.userId ?? "-",
    },
    {
      key: "email",
      header: content.colEmail,
      render: (log) => log.email ?? "-",
    },
    {
      key: "ip",
      header: content.colIp,
      cellClassName: "font-mono text-xs",
      render: (log) => log.ip ?? "-",
    },
    {
      key: "userAgent",
      header: content.colUserAgent,
      cellClassName: "max-w-56 truncate text-sm text-muted-foreground",
      render: (log) => log.userAgent ?? "-",
    },
    {
      key: "result",
      header: content.colResult,
      render: (log) =>
        log.result === "success" ? (
          <StatusTag status="success" text={displayText(content.resultSuccess)} />
        ) : (
          <StatusTag status="error" text={displayText(content.resultFailed)} />
        ),
    },
    {
      key: "failReason",
      header: content.colFailReason,
      cellClassName: "max-w-40 truncate text-sm text-muted-foreground",
      render: (log) => log.failReason ?? "-",
    },
    timeColumn<LoginLogItem>(content.colTime, formatDate),
    {
      key: "detail",
      header: detailLabel,
      render: (log) => (
        <Button variant="ghost" size="sm" onClick={() => onDetail(log)}>
          {detailLabel}
        </Button>
      ),
    },
  ];
}
