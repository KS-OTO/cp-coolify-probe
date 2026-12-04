"use client";

import { useCallback, useEffect, useState } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { adminListUserSessions, adminRevokeUserSession } from "@/actions/admin-user-sessions";
import { ConfirmDialog } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { nonEmpty } from "@/lib/text";

/** 官方 admin 通道的会话行（含代登录发起人；令牌不在此列） */
export interface AdminSessionRow {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  impersonatedBy: string | null;
}

/** 结构守卫：Server Action 返回的 unknown 在进入渲染前校验 */
function isSessionRows(value: unknown): value is AdminSessionRow[] {
  return Array.isArray(value) && value.every((row) => typeof row === "object" && row !== null);
}

/**
 * 目标用户会话表（管理员视角）。
 *
 * @remarks Phase 3：数据经 `users.sessions` procedure（官方
 * `auth.api.listUserSessions`）读取；吊销经 `users.revokeSession`
 * （官方 `auth.api.revokeUserSession`，令牌仅服务端持有）。
 *
 * @param props - 目标用户 ID
 * @returns 会话卡片
 */
// oxlint-disable-next-line max-lines-per-function -- 会话表 JSX + 吊销确认
export function UserSessionsCard({ userId }: { userId: string }): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  const { formatDate } = useAppFormatter();
  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await adminListUserSessions(userId);
      if (result.ok && isSessionRows(result.data)) {
        setSessions(result.data);
      } else if (!result.ok) {
        toast.error(nonEmpty(result.error?.message, String(content.sessionsLoadFailed)));
      }
    } catch {
      toast.error(String(content.sessionsLoadFailed));
    } finally {
      setLoading(false);
    }
  }, [userId, content.sessionsLoadFailed]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 首屏异步加载；setState 发生在 await 之后
    void load();
  }, [load]);

  /** 日期渲染防御：空值/非法值回退占位符 */
  const fmtDateTime = (value?: string): string =>
    value ? formatDate(new Date(value), { dateStyle: "medium", timeStyle: "short" }) : "-";

  const revoke = async (sessionId: string) => {
    setBusyId(sessionId);
    try {
      const result = await adminRevokeUserSession({ userId, sessionId });
      if (result.ok) {
        toast.success(String(content.sessionRevoked));
        await load();
      } else {
        toast.error(nonEmpty(result.error?.message, String(content.sessionRevokeFailed)));
      }
    } catch {
      toast.error(String(content.sessionRevokeFailed));
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex justify-center py-6">
          <Spinner />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent>
        {sessions.length === 0 ? (
          <EmptyState type="empty" fullscreen={false} description={content.sessionsEmpty} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{content.colIp}</TableHead>
                <TableHead>{content.colUserAgent}</TableHead>
                <TableHead>{content.colSessionCreatedAt}</TableHead>
                <TableHead>{content.colExpiresAt}</TableHead>
                <TableHead>{content.colActions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((session) => (
                <TableRow key={session.id}>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-2">
                      {session.ipAddress ?? "-"}
                      {session.impersonatedBy ? (
                        <Badge variant="outline" className="font-normal">
                          {String(content.sessionImpersonated)}
                        </Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-[320px] truncate">
                    {session.userAgent ?? "-"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {fmtDateTime(session.createdAt)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {fmtDateTime(session.expiresAt)}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === session.id}
                      onClick={() => setConfirmId(session.id)}
                    >
                      {busyId === session.id ? <Spinner data-icon="inline-start" /> : null}
                      {String(content.revokeSession)}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <ConfirmDialog
          open={confirmId !== null}
          title={String(content.revokeSession)}
          description={String(content.revokeSessionConfirmDesc)}
          confirmLabel={String(content.confirm)}
          busy={busyId !== null}
          destructive
          onCancel={() => setConfirmId(null)}
          onConfirm={() => {
            if (confirmId) void revoke(confirmId);
          }}
        />
      </CardContent>
    </Card>
  );
}
