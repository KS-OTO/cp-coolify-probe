"use client";

/**
 * A13「APP 用户详情」的通知与反馈、v1 遗留、额度占位三块展示。
 *
 * 从 `account-detail-sections.tsx` 抽出以满足单文件 ≤500 行；纯展示，无请求。
 */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import {
  Field,
  stamp,
  text,
  type AccountActivity,
  type AccountConsent,
  type AccountDetail,
  type AccountRuleFile,
  type DetailContent,
  type Formatter,
} from "./account-detail-primitives";

/** 通知与反馈 tab */
// oxlint-disable-next-line max-lines-per-function -- JSX 组合体：通知/反馈/同意三块共享同一组 content·format·account，拆分会重复穿透 props
export function ActivityTab({
  activity,
  consents,
  content,
  format,
}: {
  activity: AccountActivity;
  consents: AccountConsent[];
  content: DetailContent;
  format: Formatter;
}): React.ReactNode {
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-sm font-medium">{text(content.notificationsTitle)}</h3>
        {activity.notifications.length === 0 ? (
          <p className="text-sm text-muted-foreground">{text(content.notificationsEmpty)}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {activity.notifications.map((item) => (
              <li
                key={item.notificationId}
                className="flex items-center justify-between gap-3 px-4 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm">{item.titleKey}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.kind} · {item.severity} · {stamp(item.createdAt, format, "—")}
                  </p>
                </div>
                <Badge variant={item.read ? "secondary" : "default"}>
                  {item.read ? text(content.read) : text(content.unread)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">{text(content.feedbackTitle)}</h3>
        {activity.feedback.length === 0 ? (
          <p className="text-sm text-muted-foreground">{text(content.feedbackEmpty)}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {activity.feedback.map((item) => (
              <li
                key={item.feedbackId}
                className="flex items-center justify-between gap-3 px-4 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm">{item.feedbackId}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.category} · {stamp(item.createdAt, format, "—")}
                  </p>
                </div>
                <Badge variant="outline">{item.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">{text(content.consentsTitle)}</h3>
        {consents.length === 0 ? (
          <p className="text-sm text-muted-foreground">{text(content.consentsEmpty)}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{text(content.cColDevice)}</TableHead>
                <TableHead>{text(content.cColState)}</TableHead>
                <TableHead>{text(content.cColConsentedAt)}</TableHead>
                <TableHead>{text(content.cColRevokedAt)}</TableHead>
                <TableHead>{text(content.cColEpoch)}</TableHead>
                <TableHead>{text(content.cColUpdated)}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {consents.map((row) => (
                <TableRow key={`${row.deviceId}:${row.consentVersion}`}>
                  <TableCell>
                    <p className="text-sm">{row.deviceName ?? row.deviceId}</p>
                    <p className="font-mono text-xs text-muted-foreground">{row.deviceId}</p>
                  </TableCell>
                  <TableCell>
                    <Badge variant={row.state === "granted" ? "default" : "destructive"}>
                      {row.state === "granted"
                        ? text(content.consentGranted)
                        : text(content.consentRevoked)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.state === "granted" ? stamp(row.consentedAt, format, "—") : "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.state === "revoked" ? stamp(row.revokedAt, format, "—") : "—"}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">{String(row.consentEpoch)}</TableCell>
                  <TableCell className="text-xs">{stamp(row.updatedAt, format, "—")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

/** 字节大小 → 人类可读（1 KB = 1024 B） */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

/** v1 遗留 tab：staff 身份桥接 + 真实 rule_files 列表 */
// oxlint-disable-next-line max-lines-per-function -- 单块展示：身份桥接 + 文件表 + 分页共享同一组 props，拆分会重复穿透
export function LegacyTab({
  account,
  legacyUserId,
  ruleFiles,
  nextCursor,
  busy,
  content,
  format,
  onLoadMore,
}: {
  account: AccountDetail["account"];
  legacyUserId: string | null;
  ruleFiles: AccountRuleFile[];
  nextCursor: string | null;
  busy: boolean;
  content: DetailContent;
  format: Formatter;
  onLoadMore: (cursor: string) => void;
}): React.ReactNode {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border p-4">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={text(content.fLegacyUser)}>
            <span className="font-mono text-xs">{legacyUserId ?? text(content.legacyNone)}</span>
          </Field>
          <Field label={text(content.fSubSuffix)}>
            <span className="font-mono text-xs">{account.casdoorSubSuffix}</span>
          </Field>
          <Field label={text(content.fCreatedAt)}>{stamp(account.createdAt, format, "—")}</Field>
          <Field label={text(content.fUpdatedAt)}>{stamp(account.updatedAt, format, "—")}</Field>
        </dl>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">{text(content.legacyFilesTitle)}</h3>
        {ruleFiles.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            {text(legacyUserId === null ? content.legacyFilesNoBridge : content.legacyFilesEmpty)}
          </p>
        ) : (
          <div className="space-y-3">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{text(content.rfColName)}</TableHead>
                  <TableHead>{text(content.rfColSize)}</TableHead>
                  <TableHead>{text(content.rfColLines)}</TableHead>
                  <TableHead>{text(content.rfColUpdated)}</TableHead>
                  <TableHead>{text(content.rfColStatus)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ruleFiles.map((file) => (
                  <TableRow key={file.id}>
                    <TableCell>
                      <p className="text-sm">{file.name}</p>
                      {file.lastDeviceId ? (
                        <p className="font-mono text-xs text-muted-foreground">
                          {file.lastDeviceId}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {format.formatNumber(file.lineCount)}
                    </TableCell>
                    <TableCell className="text-xs">{stamp(file.updatedAt, format, "—")}</TableCell>
                    <TableCell>
                      <Badge variant="outline">v{file.version}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {nextCursor ? (
              <div className="flex justify-center">
                <Button variant="outline" disabled={busy} onClick={() => onLoadMore(nextCursor)}>
                  {text(content.loadMore)}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      <p className="text-xs text-muted-foreground">{text(content.legacyHint)}</p>
    </div>
  );
}

/** 额度占位卡（删除聚合等写面未启用；默认关闭） */
export function QuotaPlaceholder({ content }: { content: DetailContent }): React.ReactNode {
  return (
    <section className="rounded-lg border border-dashed border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">{text(content.quotaTitle)}</p>
          <p className="text-xs text-muted-foreground">{text(content.quotaHint)}</p>
        </div>
        <Button variant="outline" size="sm" disabled>
          {text(content.quotaAction)}
        </Button>
      </div>
    </section>
  );
}
