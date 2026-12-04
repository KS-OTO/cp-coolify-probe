/**
 * A14「防护配置详情」展示层（纯展示）。
 *
 * 五个区块：版本条 / 条目表 / 网络策略 / 涉及设备 / 应用回执。
 * 所有写动作由容器传入回调，本文件不触网。
 */
"use client";

import Link from "next/link";
import type React from "react";

import { Copy as CopyIcon } from "lucide-react";
import { toast } from "sonner";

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
import { client } from "@/lib/api/client";
import type { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { entryTypeLabel } from "./entries-filter-bar";
import type policyDetailDictionary from "./policy-detail.content";

/** 字典节点形态 */
export type Copy = { value: string };

/** 字典形态 */
export type PolicyDetailContent = { [K in keyof typeof policyDetailDictionary.content]: Copy };

/** 详情（`policiesAdmin.get`） */
export type PolicyDetail = Awaited<ReturnType<typeof client.policiesAdmin.get>>;

/** 条目行 */
export type PolicyEntry = Awaited<
  ReturnType<typeof client.policiesAdmin.listEntries>
>["items"][number];

/** 回执行 */
export type PolicyReceipt = Awaited<
  ReturnType<typeof client.policiesAdmin.listReceipts>
>["items"][number];

/** 格式化器 */
export type Formatter = ReturnType<typeof useAppFormatter>;

/** 取值小工具 */
const text = (copy: Copy | undefined): string => copy?.value ?? "";

/** 时间短格式 */
const stamp = (value: string | null, format: Formatter, placeholder = "—"): string =>
  value
    ? format.formatDate(new Date(value), { dateStyle: "medium", timeStyle: "short" })
    : placeholder;

/** 复制策略集 ID：剪贴板不可用时提示手动复制 */
async function copyPolicyId(policyId: string, content: PolicyDetailContent): Promise<void> {
  try {
    await navigator.clipboard.writeText(policyId);
    toast.success(text(content.copyPolicyIdDone));
  } catch {
    toast.error(text(content.copyPolicyIdFailed));
  }
}

/** 键值行 */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-all">{children}</dd>
    </div>
  );
}

/** 版本条：三个独立 revision + mergeSpec + 状态 */
export function VersionBar({
  detail,
  content,
  format,
  accountHref,
}: {
  detail: PolicyDetail;
  content: PolicyDetailContent;
  format: Formatter;
  accountHref: string;
}): React.ReactNode {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">{detail.name}</h2>
            <Badge variant={detail.status === "active" ? "default" : "secondary"}>
              {detail.status === "active"
                ? text(content.statusActive)
                : text(content.statusArchived)}
            </Badge>
          </div>
          <p className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
            <span className="break-all">{detail.policyId}</span>
            <Button
              aria-label={text(content.copyPolicyId)}
              size="icon-xs"
              variant="ghost"
              onClick={() => void copyPolicyId(detail.policyId, content)}
            >
              <CopyIcon aria-hidden="true" />
            </Button>
          </p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <p>
            {text(content.accountLabel)}:{" "}
            <Link className="underline-offset-2 hover:underline" href={accountHref}>
              {detail.accountDisplayName ?? detail.accountId}
            </Link>
          </p>
          <p>{detail.accountEmailMasked}</p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label={text(content.fPolicyRevision)}>
          <span className="tabular-nums">{String(detail.policyRevision)}</span>
        </Field>
        <Field label={text(content.fEntriesRevision)}>
          <span className="tabular-nums">{String(detail.entriesRevision)}</span>
        </Field>
        <Field label={text(content.fNetworkRevision)}>
          <span className="tabular-nums">{String(detail.networkPolicyRevision)}</span>
        </Field>
        <Field label={text(content.fMergeSpec)}>{detail.mergeSpecVersion}</Field>
        <Field label={text(content.fCreatedAt)}>{stamp(detail.createdAt, format)}</Field>
        <Field label={text(content.fUpdatedAt)}>{stamp(detail.updatedAt, format)}</Field>
      </dl>

      <p className="mt-3 text-xs text-muted-foreground">{text(content.revisionHint)}</p>
    </section>
  );
}

/** 条目行（kind 徽标、pattern 与原始形态、墓碑时间、来源与启停） */
function EntryRow({
  entry,
  content,
  format,
}: {
  entry: PolicyEntry;
  content: PolicyDetailContent;
  format: Formatter;
}): React.ReactNode {
  return (
    <TableRow>
      <TableCell>
        <Badge variant={entry.kind === "blacklist" ? "destructive" : "secondary"}>
          {entry.kind === "blacklist" ? text(content.kindBlacklist) : text(content.kindWhitelist)}
        </Badge>
      </TableCell>
      <TableCell>
        <div className="space-y-0.5">
          <p className="line-clamp-[8] font-mono text-xs break-all" title={entry.pattern}>
            {entry.pattern}
          </p>
          {entry.rawPattern !== entry.pattern ? (
            <p className="text-xs text-muted-foreground">
              {text(content.rawLabel)}: <span className="font-mono">{entry.rawPattern}</span>
            </p>
          ) : null}
          {entry.deletedAt ? (
            <p className="text-xs text-destructive">
              {text(content.tombstoned)}: {stamp(entry.deletedAt, format)}
            </p>
          ) : null}
        </div>
      </TableCell>
      <TableCell className="text-xs">{entryTypeLabel(entry.entryType, content)}</TableCell>
      <TableCell className="text-xs">{categoryLabel(entry.category)}</TableCell>
      <TableCell className="text-xs">
        <OriginCell entry={entry} content={content} />
      </TableCell>
      <TableCell>
        <Badge variant={entry.enabled ? "outline" : "secondary"}>
          {entry.enabled ? text(content.enabled) : text(content.disabled)}
        </Badge>
      </TableCell>
      <TableCell className="text-xs">{stamp(entry.updatedAt, format)}</TableCell>
    </TableRow>
  );
}

/** 分类展示：空值统一显示破折号 */
function categoryLabel(category: string | null): string {
  if (category === null) return "—";
  const trimmed = category.trim();
  return trimmed === "" ? "—" : trimmed;
}

/** 来源单元格：用户规则，或来源包（sourceId 截断 8 位，全文进 title） */
function OriginCell({ entry, content }: { entry: PolicyEntry; content: PolicyDetailContent }) {
  if (entry.origin !== "source") return <>{text(content.originUser)}</>;
  const shortId =
    entry.sourceId !== null && entry.sourceId.length > 8
      ? `${entry.sourceId.slice(0, 8)}…`
      : entry.sourceId;
  return (
    <>
      {text(content.originSource)} ·{" "}
      {shortId ? (
        <span className="font-mono" title={entry.sourceId ?? undefined}>
          {shortId}
        </span>
      ) : (
        "—"
      )}
    </>
  );
}

/** 条目表（含 kind 筛选与墓碑开关由容器负责） */
export function EntriesSection({
  entries,
  counts,
  nextCursor,
  busy,
  content,
  format,
  onLoadMore,
}: {
  entries: PolicyEntry[];
  counts: PolicyDetail["kindCounts"];
  nextCursor: string | null;
  busy: boolean;
  content: PolicyDetailContent;
  format: Formatter;
  onLoadMore: () => void;
}): React.ReactNode {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{text(content.entriesTitle)}</h3>
        <p className="text-xs text-muted-foreground">
          {text(content.entriesCounts)
            .replace("{active}", String(counts.activeEntries))
            .replace("{deleted}", String(counts.deletedEntries))
            .replace("{blacklist}", String(counts.blacklist))
            .replace("{whitelist}", String(counts.whitelist))
            .replace("{source}", String(counts.fromSource))}
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{text(content.entriesEmpty)}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{text(content.eColKind)}</TableHead>
              <TableHead>{text(content.eColPattern)}</TableHead>
              <TableHead>{text(content.eColType)}</TableHead>
              <TableHead>{text(content.eColCategory)}</TableHead>
              <TableHead>{text(content.eColOrigin)}</TableHead>
              <TableHead>{text(content.eColEnabled)}</TableHead>
              <TableHead>{text(content.eColUpdated)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <EntryRow key={entry.entryId} entry={entry} content={content} format={format} />
            ))}
          </TableBody>
        </Table>
      )}

      {nextCursor ? (
        <div className="flex justify-center">
          <Button variant="outline" disabled={busy} onClick={onLoadMore}>
            {text(content.loadMore)}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** 网络策略（原始列投影：按键排序渲染，空值为 —） */
export function NetworkSection({
  networkPolicy,
  open,
  onToggle,
  content,
}: {
  networkPolicy: Record<string, unknown> | null;
  open: boolean;
  onToggle: () => void;
  content: PolicyDetailContent;
}): React.ReactNode {
  const rows = networkPolicy
    ? Object.entries(networkPolicy)
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .toSorted(([a], [b]) => a.localeCompare(b))
    : [];

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{text(content.networkTitle)}</h3>
        <Button variant="ghost" size="sm" onClick={onToggle} aria-expanded={open}>
          {open ? text(content.collapse) : text(content.expand)}
        </Button>
      </div>
      {!networkPolicy ? (
        <p className="text-sm text-muted-foreground">{text(content.networkEmpty)}</p>
      ) : open ? (
        <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border p-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(([key, value]) => (
            <Field key={key} label={key}>
              <span className="font-mono text-xs">{formatValue(value)}</span>
            </Field>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

/** 值格式化：布尔用 yes/no，数组/对象 JSON */
function formatValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return JSON.stringify(value);
}

/** 涉及设备（≤3 摘要 + 总数） */
export function DevicesSection({
  devices,
  content,
  format,
  viewAllHref = null,
}: {
  devices: PolicyDetail["devices"];
  content: PolicyDetailContent;
  format: Formatter;
  viewAllHref?: string | null;
}): React.ReactNode {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">
        {text(content.devicesTitle)} ({devices.count})
      </h3>
      {devices.samples.length === 0 ? (
        <p className="text-sm text-muted-foreground">{text(content.devicesEmpty)}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {devices.samples.map((device) => (
            <li key={device.deviceId} className="flex items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm">{device.name}</p>
                <p className="font-mono text-xs text-muted-foreground">{device.deviceId}</p>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={device.role === "master" ? "default" : "secondary"}>
                  {device.role === "master" ? text(content.roleMaster) : text(content.roleMember)}
                </Badge>
                <Badge variant={device.status === "active" ? "outline" : "secondary"}>
                  {deviceStatusLabel(device.status, content)}
                </Badge>
                {stamp(device.lastSeenAt, format, text(content.neverSeen))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {devices.count > 0 ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {devices.count > devices.samples.length ? (
            <span>
              {text(content.devicesMore).replace(
                "{rest}",
                String(devices.count - devices.samples.length),
              )}
            </span>
          ) : null}
          {viewAllHref ? (
            <Link className="underline-offset-2 hover:underline" href={viewAllHref}>
              {text(content.viewAllDevices)}
            </Link>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

/** 设备状态 → 展示文案（未知值原样回显） */
function deviceStatusLabel(status: string, content: PolicyDetailContent): string {
  if (status === "active") return text(content.deviceStatusActive);
  if (status === "suspended") return text(content.deviceStatusSuspended);
  if (status === "removed") return text(content.deviceStatusRemoved);
  return status;
}

/** 应用回执（≤10） */
export function ReceiptsSection({
  receipts,
  content,
  format,
}: {
  receipts: PolicyReceipt[];
  content: PolicyDetailContent;
  format: Formatter;
}): React.ReactNode {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{text(content.receiptsTitle)}</h3>
      {receipts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{text(content.receiptsEmpty)}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{text(content.rColDevice)}</TableHead>
              <TableHead>{text(content.rColRevision)}</TableHead>
              <TableHead>{text(content.rColResult)}</TableHead>
              <TableHead>{text(content.rColConflicts)}</TableHead>
              <TableHead>{text(content.rColApplied)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {receipts.map((receipt) => (
              <TableRow
                key={`${receipt.deviceId}:${String(receipt.revision)}:${receipt.appliedAt}`}
              >
                <TableCell>
                  <p className="text-sm">{receipt.deviceName ?? receipt.deviceId}</p>
                  <p className="font-mono text-xs text-muted-foreground">{receipt.deviceId}</p>
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {String(receipt.revision)}
                </TableCell>
                <TableCell>
                  <Badge variant={resultVariant(receipt.result)}>{receipt.result}</Badge>
                  {receipt.errorCode ? (
                    <p className="font-mono text-xs text-destructive">{receipt.errorCode}</p>
                  ) : null}
                </TableCell>
                <TableCell className="text-xs tabular-nums">
                  {String(receipt.conflictCount)}
                </TableCell>
                <TableCell className="text-xs">
                  {stamp(receipt.appliedAt, format)}
                  {receipt.durationMs !== null ? (
                    <span className="text-muted-foreground">
                      {" "}
                      · {String(receipt.durationMs)} ms
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

/** 回执结果 → Badge 变体 */
function resultVariant(
  result: PolicyReceipt["result"],
): "default" | "secondary" | "destructive" | "outline" {
  if (result === "applied") return "outline";
  if (result === "rejected") return "destructive";
  if (result === "failed") return "destructive";
  return "secondary";
}
