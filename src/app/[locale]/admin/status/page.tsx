"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "cn";
import { Database, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { adminGetSystemStatus, type SystemStatusData } from "@/actions/system";
import LoadingState from "@/components/semantic/LoadingState";
import StatusTag, { type StatusType } from "@/components/semantic/StatusTag";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * 将秒数格式化为人类可读的运行时长（语言中立）。
 *
 * @param seconds - 运行秒数
 * @returns 如 `1h 1m 1s` / `1m 1s` / `1s`
 */
function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** 整体状态 → StatusTag 类型映射 */
function toStatusType(status: SystemStatusData["status"]): StatusType {
  if (status === "ok") return "success";
  if (status === "degraded") return "pending";
  return "error";
}

/** 整体状态 → 文案（ok/degraded/error） */
function resolveOverallText(
  overall: SystemStatusData["status"],
  content: ReturnType<typeof useIntlayer<"admin-status">>,
): string {
  if (overall === "ok") return content.statusOk;
  if (overall === "degraded") return content.statusDegraded;
  return content.statusError;
}

/** 数据库状态卡：连通性 + 延迟 + 整体状态 */
function renderDatabaseCard(
  data: SystemStatusData | null,
  content: ReturnType<typeof useIntlayer<"admin-status">>,
  overall: SystemStatusData["status"],
  overallText: string,
): ReactNode {
  const dbOk = data?.database.status === "ok";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Database className="size-4 text-muted-foreground" aria-hidden="true" />
          {content.dbTitle}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <InfoRow label={content.dbTitle}>
          {dbOk ? (
            <StatusTag status="success" text={content.dbConnected} />
          ) : (
            <StatusTag status="error" text={content.dbDisconnected} />
          )}
        </InfoRow>
        <InfoRow label={content.dbLatency}>{data?.database.latencyMs ?? 0} ms</InfoRow>
        <InfoRow label={content.overallStatus}>
          <StatusTag status={toStatusType(overall)} text={overallText} />
        </InfoRow>
      </CardContent>
    </Card>
  );
}

/** 版本信息卡：版本 / 运行环境 / 运行时长 / 构建时间 */
function renderVersionCard(
  data: SystemStatusData | null,
  content: ReturnType<typeof useIntlayer<"admin-status">>,
): ReactNode {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Server className="size-4 text-muted-foreground" aria-hidden="true" />
          {content.versionTitle}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <InfoRow label={content.version}>{data?.version ?? "—"}</InfoRow>
        <InfoRow label={content.environment}>{data?.environment ?? "—"}</InfoRow>
        <InfoRow label={content.uptime}>{formatUptime(data?.uptime ?? 0)}</InfoRow>
        <InfoRow label={content.buildTime}>{data?.buildTime ?? content.buildTimeUnknown}</InfoRow>
      </CardContent>
    </Card>
  );
}

/** 缓存状态卡：会话缓存 + OAuth 缓存 */
function renderCacheCard(
  data: SystemStatusData | null,
  content: ReturnType<typeof useIntlayer<"admin-status">>,
): ReactNode {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
          {content.cacheTitle}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <InfoRow label={content.sessionCache}>
          {data?.cache.sessionCacheEnabled ? (
            <StatusTag status="success" text={content.cacheEnabled} />
          ) : (
            <StatusTag status="disabled" text={content.cacheDisabled} />
          )}
        </InfoRow>
        <InfoRow label={content.oauthCache}>
          {data?.cache.oauthProviderCached ? (
            <StatusTag status="success" text={content.cacheEnabled} />
          ) : (
            <StatusTag status="disabled" text={content.cacheNone} />
          )}
        </InfoRow>
      </CardContent>
    </Card>
  );
}

/** 状态卡内的标签-值行 */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">{children}</span>
    </div>
  );
}

/**
 * 管理后台系统运行状态页（A11）。
 *
 * 展示数据库连通性（select 1 探测 + 延迟）、版本 / 运行环境 / 运行时长、
 * 缓存状态；支持手动刷新重新探测（pending 态禁用按钮）。
 *
 * @returns 运行状态页 JSX
 */
export default function AdminStatusPage() {
  const content = useIntlayer("admin-status");

  const [data, setData] = useState<SystemStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 探测系统状态（isRefresh=true 时保留现有数据，仅按钮进入 pending） */
  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await adminGetSystemStatus();
        if (res.ok && res.data) {
          setData(res.data);
        } else {
          setError(res.error?.message ?? content.msgLoadFailed);
        }
      } catch {
        setError(content.msgLoadFailed);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [content.msgLoadFailed],
  );

  // 首次加载
  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  const overall = data?.status ?? "ok";
  const overallText = resolveOverallText(overall, content);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{content.title}</h1>
          <p className="text-sm text-muted-foreground">{content.description}</p>
        </div>
        <Button onClick={() => void load(true)} disabled={loading || refreshing}>
          <RefreshCw
            className={cn("mr-2 size-4", refreshing && "animate-spin")}
            aria-hidden="true"
          />
          {refreshing ? content.refreshing : content.refresh}
        </Button>
      </div>

      <LoadingState loading={loading} error={error} isEmpty={false} onRetry={() => void load()}>
        <div className="grid gap-6 md:grid-cols-2">
          {renderDatabaseCard(data, content, overall, overallText)}
          {renderVersionCard(data, content)}
          {renderCacheCard(data, content)}
        </div>
      </LoadingState>
    </div>
  );
}
