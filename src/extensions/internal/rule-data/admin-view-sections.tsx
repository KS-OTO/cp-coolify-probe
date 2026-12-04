/**
 * Admin「用户规则数据」视图 UI 子组件与共享类型（issue #110 Part 2，内部层）。
 *
 * 由 admin-view.tsx（容器 + 操作编排）消费；本文件只承载展示与共享类型。
 */
"use client";

import { Download, Eye, Trash2 } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { ConfirmDialog } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import type { AdminRuleFileRow } from "./service";

/** 字典内容访问视图（intlayer 节点均带 .value） */
export type ContentView = ReturnType<typeof useIntlayer<"rule-data-admin">>;

/** 列表项（ruleDataAdmin.list 输出，不含 objectKey） */
export type AdminRuleFile = AdminRuleFileRow;

/** 每页条数 */
export const PAGE_SIZE = 20;

/** 预览数据 */
export interface PreviewData {
  file: AdminRuleFile;
  lines: string[];
  truncated: boolean;
}

/** 统计卡数据 */
export interface AdminStats {
  files: number;
  users: number;
  totalBytes: number;
}

/** busy 标记 setter（行操作期间锁定该行按钮 / load-more） */
export type SetBusyId = (id: string | null) => void;

/** 字节 → 人类可读大小 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(2)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/** 统计卡片区 */
export function StatsCards({ stats, content }: { stats: AdminStats; content: ContentView }) {
  const cards = [
    { label: content.statFiles.value as string, value: String(stats.files) },
    { label: content.statUsers.value as string, value: String(stats.users) },
    { label: content.statBytes.value as string, value: formatBytes(stats.totalBytes) },
  ];
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {cards.map((card) => (
        <Card key={card.label}>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-semibold">{card.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** 预览对话框（React 默认转义渲染 = 防存储型 XSS，§5.2） */
export function PreviewDialog({
  preview,
  onClose,
  content,
}: {
  preview: PreviewData;
  onClose: () => void;
  content: ContentView;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        void (!open && onClose());
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{preview.file.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <div className="text-sm text-muted-foreground">
            v{preview.file.version} · {formatBytes(preview.file.sizeBytes)} ·{" "}
            {preview.file.sha256.slice(0, 12)}…
          </div>
          <pre
            aria-live="polite"
            className="max-h-80 overflow-auto rounded bg-muted p-3 font-mono text-xs"
          >
            {preview.lines
              .map((line, i) => `${String(i + 1).padStart(3, " ")} | ${line}`)
              .join("\n")}
            {preview.truncated ? `\n… ${content.previewTruncated.value}` : ""}
          </pre>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 删除确认对话框（US-M4：输入文件名确认） */
export function RemoveConfirmDialog({
  target,
  input,
  busy,
  onInputChange,
  onCancel,
  onConfirm,
  content,
}: {
  target: AdminRuleFile;
  input: string;
  busy: boolean;
  onInputChange: (v: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  content: ContentView;
}) {
  const canConfirm = input === target.name && !busy;
  return (
    <ConfirmDialog
      open
      title={content.removeTitle.value}
      description={content.removeHint.value?.replace?.("{name}", target.name) ?? content.removeHint}
      confirmLabel={content.actionRemove.value}
      confirmDisabled={!canConfirm}
      busy={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <input
        aria-label={content.removeInputLabel.value}
        className="w-full rounded border px-3 py-2 text-base"
        value={input}
        onChange={(e) => onInputChange(e.target.value)}
      />
    </ConfirmDialog>
  );
}

/** 行操作按钮组 */
export function RowActions({
  file,
  busy,
  onPreview,
  onDownload,
  onRemove,
  content,
}: {
  file: AdminRuleFile;
  busy: boolean;
  onPreview: (f: AdminRuleFile) => void;
  onDownload: (f: AdminRuleFile) => void;
  onRemove: (f: AdminRuleFile) => void;
  content: ContentView;
}) {
  return (
    <div className="flex gap-1">
      <button
        type="button"
        aria-label={content.actionPreview.value}
        disabled={busy}
        onClick={() => onPreview(file)}
        className="p-2"
      >
        <Eye className="size-4" />
      </button>
      <button
        type="button"
        aria-label={content.actionDownload.value}
        disabled={busy}
        onClick={() => onDownload(file)}
        className="p-2"
      >
        <Download className="size-4" />
      </button>
      <button
        type="button"
        aria-label={content.actionRemove.value}
        disabled={busy}
        onClick={() => onRemove(file)}
        className="p-2 text-destructive"
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

/** 规则文件表格 */
export function RuleDataTable({
  items,
  busyId,
  onPreview,
  onDownload,
  onRemove,
  content,
}: {
  items: AdminRuleFile[];
  busyId: string | null;
  onPreview: (f: AdminRuleFile) => void;
  onDownload: (f: AdminRuleFile) => void;
  onRemove: (f: AdminRuleFile) => void;
  content: ContentView;
}) {
  const { formatDate } = useAppFormatter();
  return (
    <div className="rounded border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{content.colName.value}</TableHead>
            <TableHead>{content.colUser.value}</TableHead>
            <TableHead>{content.colSize.value}</TableHead>
            <TableHead>{content.colVersion.value}</TableHead>
            <TableHead>{content.colLines.value}</TableHead>
            <TableHead>{content.colUpdatedAt.value}</TableHead>
            <TableHead>{content.colActions.value}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((file) => (
            <TableRow key={file.id}>
              <TableCell>{file.name}</TableCell>
              <TableCell>{file.userEmail ?? file.userId}</TableCell>
              <TableCell>{formatBytes(file.sizeBytes)}</TableCell>
              <TableCell>v{file.version}</TableCell>
              <TableCell>{file.lineCount}</TableCell>
              <TableCell>{formatDate(new Date(file.updatedAtIso))}</TableCell>
              <TableCell>
                <RowActions
                  file={file}
                  busy={busyId === file.id}
                  onPreview={onPreview}
                  onDownload={onDownload}
                  onRemove={onRemove}
                  content={content}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** 错误横幅（重试经 reloadKey 触发 effect 重新加载） */
export function ErrorBanner({
  error,
  content,
  onRetry,
}: {
  error: string;
  content: ContentView;
  onRetry: () => void;
}) {
  return (
    <div className="rounded border border-destructive p-4 text-destructive" role="alert">
      {error}
      <button type="button" className="ml-2 underline" onClick={onRetry}>
        {content.retry.value}
      </button>
    </div>
  );
}

/** 文件名筛选输入框（变更即触发 effect 重新 list） */
export function FilterBar({
  value,
  content,
  onChange,
}: {
  value: string;
  content: ContentView;
  onChange: (v: string) => void;
}) {
  return (
    <input
      aria-label={content.filterNameLabel.value}
      className="w-64 rounded border px-3 py-2 text-base"
      placeholder={content.filterNameLabel.value}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** 表格区（统计卡 + 筛选 + 表格 + 空态；错误态由父级分支） */
export function TableSection({
  stats,
  items,
  loading,
  nameFilter,
  busyId,
  content,
  onFilterChange,
  onPreview,
  onDownload,
  onRemove,
}: {
  stats: AdminStats | null;
  items: AdminRuleFile[];
  loading: boolean;
  nameFilter: string;
  busyId: string | null;
  content: ContentView;
  onFilterChange: (v: string) => void;
  onPreview: (f: AdminRuleFile) => void;
  onDownload: (f: AdminRuleFile) => void;
  onRemove: (f: AdminRuleFile) => void;
}) {
  return (
    <>
      {stats ? <StatsCards stats={stats} content={content} /> : null}
      <FilterBar value={nameFilter} content={content} onChange={onFilterChange} />
      <RuleDataTable
        items={items}
        busyId={busyId}
        onPreview={onPreview}
        onDownload={onDownload}
        onRemove={onRemove}
        content={content}
      />
      {items.length === 0 && !loading ? (
        <EmptyState
          type={nameFilter ? "no-result" : "empty"}
          fullscreen={false}
          title={nameFilter ? content.emptyFiltered.value : content.empty.value}
          description=""
        />
      ) : null}
    </>
  );
}
