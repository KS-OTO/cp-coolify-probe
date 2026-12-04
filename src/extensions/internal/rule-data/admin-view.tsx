/**
 * Admin「用户规则数据」视图容器（issue #110 Part 2，内部层客户端组件）。
 *
 * 职责：操作编排 hook（预览/下载/删除/加载更多）+ 数据加载 hook；
 * 展示子组件见 ./admin-view-sections.tsx。
 */
"use client";

import { useEffect, useState } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { client } from "@/lib/api/client";
import { toastError } from "@/lib/ui/toast-error";

import {
  ErrorBanner,
  PreviewDialog,
  RemoveConfirmDialog,
  TableSection,
  type AdminRuleFile,
  type AdminStats,
  type ContentView,
  type PreviewData,
  type SetBusyId,
  PAGE_SIZE,
} from "./admin-view-sections";

/** 列表查询参数（首屏与加载更多共用；可选筛选键缺省时不下发） */
function listQuery(
  userId: string | undefined,
  nameFilter: string,
  cursor?: string,
): { limit: number; cursor?: string; userId?: string; name?: string } {
  return {
    limit: PAGE_SIZE,
    ...(cursor ? { cursor } : {}),
    ...(userId ? { userId } : {}),
    ...(nameFilter ? { name: nameFilter } : {}),
  };
}

/** 预览前 50 行：成功写入 preview 状态，失败 → toast */
async function previewOp(
  file: AdminRuleFile,
  content: ContentView,
  setBusyId: SetBusyId,
  setPreview: (p: PreviewData | null) => void,
): Promise<void> {
  setBusyId(file.id);
  try {
    setPreview(await client.ruleDataAdmin.preview({ id: file.id }));
  } catch {
    toastError(undefined, content.errorPreview.value ?? "PREVIEW_FAILED");
  } finally {
    setBusyId(null);
  }
}

/** 下载：取预签名 URL 并新窗口打开（失败 → toast） */
async function downloadOp(
  file: AdminRuleFile,
  content: ContentView,
  setBusyId: SetBusyId,
): Promise<void> {
  setBusyId(file.id);
  try {
    const res = await client.ruleDataAdmin.downloadUrl({ id: file.id });
    window.open(res.downloadUrl, "_blank", "noopener,noreferrer");
  } catch {
    toastError(undefined, content.errorDownload.value ?? "DOWNLOAD_FAILED");
  } finally {
    setBusyId(null);
  }
}

/** 删除：成功 → toast + onRemoved（关确认框并触发重载）；失败 → toast 后端消息 */
async function removeOp(
  file: AdminRuleFile,
  content: ContentView,
  setBusyId: SetBusyId,
  onRemoved: () => void,
): Promise<void> {
  setBusyId(file.id);
  try {
    await client.ruleDataAdmin.remove({ id: file.id });
    toast.success(content.toastRemoved.value ?? "REMOVED");
    onRemoved();
  } catch (removeError) {
    toastError(removeError, content.errorRemove.value ?? "REMOVE_FAILED");
  } finally {
    setBusyId(null);
  }
}

/** 加载更多：按 cursor 拉取下一页（错误上抛，交由调用方 void 语义处理） */
async function loadMoreOp(
  cursor: string,
  userId: string | undefined,
  nameFilter: string,
  setBusyId: SetBusyId,
  signal?: AbortSignal,
): Promise<{ items: AdminRuleFile[]; nextCursor: string | null } | null> {
  setBusyId("load-more");
  try {
    return await client.ruleDataAdmin.list(listQuery(userId, nameFilter, cursor), { signal });
  } finally {
    setBusyId(null);
  }
}

/** oRPC 错误是否代表权限不足（ORPCError 携带 code 字段） */
function isForbiddenError(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === "FORBIDDEN"
  );
}

/** 列表数据加载（stats + list；nameFilter/userId 变更与 reloadKey 自增触发重载） */
function useRuleDataList(
  userId: string | undefined,
  nameFilter: string,
  content: ContentView,
): {
  stats: AdminStats | null;
  items: AdminRuleFile[];
  nextCursor: string | null;
  loading: boolean;
  error: string | null;
  forbidden: boolean;
  reload: () => void;
  appendPage: (res: { items: AdminRuleFile[]; nextCursor: string | null }) => void;
} {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [items, setItems] = useState<AdminRuleFile[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  // content 来自 intlayer 字典缓存（引用稳定）
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const load = async () => {
      try {
        const statsRes = await client.ruleDataAdmin.stats(undefined, { signal: controller.signal });
        const listRes = await client.ruleDataAdmin.list(listQuery(userId, nameFilter), {
          signal: controller.signal,
        });
        if (!cancelled) {
          setStats(statsRes);
          setItems(listRes.items);
          setNextCursor(listRes.nextCursor ?? null);
          setError(null);
          setForbidden(false);
        }
      } catch (e) {
        // 透传服务端 message（oRPC ORPCError 携带模糊化文案，如「权限不足」），
        // 无 message 才回退本地字典——线上排查需要可见的失败语义而非笼统「加载失败」
        if (!cancelled) {
          setForbidden(isForbiddenError(e));
          setError(
            e instanceof Error && e.message
              ? e.message
              : (content.errorLoad.value ?? "LOAD_FAILED"),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
    // reloadKey 为手动刷新信号（重试/删除成功后自增触发重载），effect 体内不引用——语义豁免
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [userId, nameFilter, reloadKey, content.errorLoad]);

  const reload = () => setReloadKey((k) => k + 1);
  const appendPage = (res: { items: AdminRuleFile[]; nextCursor: string | null }) => {
    setItems((prev) => [...prev, ...res.items]);
    setNextCursor(res.nextCursor ?? null);
  };
  return { stats, items, nextCursor, loading, error, forbidden, reload, appendPage };
}

/** 操作编排 hook（预览/下载/删除/加载更多 + 确认框/预览局部状态） */
function useRuleDataOps(
  userId: string | undefined,
  nameFilter: string,
  content: ContentView,
  reload: () => void,
  appendPage: (res: { items: AdminRuleFile[]; nextCursor: string | null }) => void,
): {
  busyId: string | null;
  preview: PreviewData | null;
  cancelPreview: () => void;
  confirmTarget: AdminRuleFile | null;
  confirmInput: string;
  setConfirmInput: (v: string) => void;
  requestRemove: (f: AdminRuleFile) => void;
  cancelRemove: () => void;
  confirmRemove: () => void;
  handlePreview: (f: AdminRuleFile) => void;
  handleDownload: (f: AdminRuleFile) => void;
  handleLoadMore: (cursor: string) => Promise<void>;
} {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<AdminRuleFile | null>(null);
  const [confirmInput, setConfirmInput] = useState("");

  const handlePreview = (file: AdminRuleFile) =>
    void previewOp(file, content, setBusyId, setPreview);
  const handleDownload = (file: AdminRuleFile) => void downloadOp(file, content, setBusyId);
  const handleRemove = (file: AdminRuleFile) =>
    void removeOp(file, content, setBusyId, () => {
      setConfirmTarget(null);
      setConfirmInput("");
      reload();
    });
  const handleLoadMore = async (cursor: string): Promise<void> => {
    const res = await loadMoreOp(cursor, userId, nameFilter, setBusyId);
    if (res) appendPage(res);
  };
  const requestRemove = (file: AdminRuleFile) => {
    setConfirmTarget(file);
    setConfirmInput("");
  };
  const confirmRemove = () => {
    if (confirmTarget) handleRemove(confirmTarget);
  };

  return {
    busyId,
    preview,
    cancelPreview: () => setPreview(null),
    confirmTarget,
    confirmInput,
    setConfirmInput,
    requestRemove,
    cancelRemove: () => setConfirmTarget(null),
    confirmRemove,
    handlePreview,
    handleDownload,
    handleLoadMore,
  };
}

/** 属性视图 props */
export interface RuleDataViewProps {
  /** 按归属用户过滤（用户详情下钻） */
  userId?: string;
}

/**
 * Admin 规则数据视图（总览/筛选/表格/预览/下载/删除）。
 */
export function RuleDataView({ userId }: RuleDataViewProps) {
  const content = useIntlayer("rule-data-admin");
  const [nameFilter, setNameFilter] = useState("");
  const { stats, items, nextCursor, loading, error, forbidden, reload, appendPage } =
    useRuleDataList(userId, nameFilter, content);
  const ops = useRuleDataOps(userId, nameFilter, content, reload, appendPage);

  if (loading && items.length === 0 && !stats) {
    return (
      <LoadingState loading={loading} error={null} isEmpty={false}>
        <span />
      </LoadingState>
    );
  }
  if (forbidden) {
    return <EmptyState type="forbidden" />;
  }

  return (
    <div className="space-y-4" data-testid="rule-data-view">
      <h1 className="text-xl font-semibold">{content.title.value}</h1>

      {error !== null ? (
        <ErrorBanner error={error} content={content} onRetry={reload} />
      ) : (
        <TableSection
          stats={stats}
          items={items}
          loading={loading}
          nameFilter={nameFilter}
          busyId={ops.busyId}
          content={content}
          onFilterChange={setNameFilter}
          onPreview={ops.handlePreview}
          onDownload={ops.handleDownload}
          onRemove={ops.requestRemove}
        />
      )}

      {nextCursor !== null ? (
        <button
          type="button"
          className="underline"
          disabled={ops.busyId !== null}
          onClick={() => void ops.handleLoadMore(nextCursor)}
        >
          {content.loadMore.value}
        </button>
      ) : null}

      {ops.preview ? (
        <PreviewDialog preview={ops.preview} onClose={ops.cancelPreview} content={content} />
      ) : null}

      {ops.confirmTarget ? (
        <RemoveConfirmDialog
          target={ops.confirmTarget}
          input={ops.confirmInput}
          busy={ops.busyId === ops.confirmTarget.id}
          onInputChange={ops.setConfirmInput}
          onCancel={ops.cancelRemove}
          onConfirm={ops.confirmRemove}
          content={content}
        />
      ) : null}
    </div>
  );
}
