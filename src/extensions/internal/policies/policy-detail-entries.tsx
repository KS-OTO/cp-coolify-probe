/**
 * A14「防护配置详情」条目区容器：类型筛选、关键词筛选、翻页。
 *
 * 筛选与翻页失败只做可重试提示（`toastError`），列表与游标保持原状——
 * 用户不会因为一次网络抖动丢掉已看到的条目，也不会拿到半页错位数据。
 */
"use client";

import type React from "react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { client } from "@/lib/api/client";
import { toastError } from "@/lib/ui/toast-error";

import { EMPTY_ENTRY_FILTERS, EntriesFilterBar, type EntriesFilters } from "./entries-filter-bar";
import {
  EntriesSection,
  type Formatter,
  type PolicyDetail,
  type PolicyDetailContent,
  type PolicyEntry,
} from "./policy-detail-sections";

/** 条目类型筛选值 */
type KindFilter = "all" | "blacklist" | "whitelist";

/** 每页条目数（服务端上限 50，含墓碑时更小） */
const ENTRY_PAGE_SIZE = 20;

/** 筛选值 → procedure 入参（`all`/空串不传，保持请求体精简） */
function entryFilterParams(filters: EntriesFilters): {
  q?: string;
  entryType?: Exclude<EntriesFilters["entryType"], "all">;
  origin?: Exclude<EntriesFilters["origin"], "all">;
  enabled?: boolean;
} {
  const params: {
    q?: string;
    entryType?: Exclude<EntriesFilters["entryType"], "all">;
    origin?: Exclude<EntriesFilters["origin"], "all">;
    enabled?: boolean;
  } = {};
  if (filters.q !== "") params.q = filters.q;
  if (filters.entryType !== "all") params.entryType = filters.entryType;
  if (filters.origin !== "all") params.origin = filters.origin;
  if (filters.enabled !== "all") params.enabled = filters.enabled === "enabled";
  return params;
}

/** 条目区属性 */
export interface PolicyEntriesPanelProps {
  policyId: string;
  counts: PolicyDetail["kindCounts"];
  content: PolicyDetailContent;
  format: Formatter;
  /** 失败提示的回退文案（字典值；同时作为 effect 的稳定依赖） */
  errorText: string;
}

/** 条目分页查询条件（第一页与翻页共用） */
interface EntryPageQuery {
  policyId: string;
  kind: KindFilter;
  includeDeleted: boolean;
  filters: EntriesFilters;
  errorText: string;
}

/** 拉一页条目：`cursor` 缺省即第一页（不传该字段，保持请求体精简） */
async function fetchEntryPage(
  query: EntryPageQuery,
  cursor?: string,
  signal?: AbortSignal,
): Promise<{ items: PolicyEntry[]; nextCursor: string | null }> {
  return client.policiesAdmin.listEntries(
    {
      policyId: query.policyId,
      kind: query.kind === "all" ? undefined : query.kind,
      ...entryFilterParams(query.filters),
      includeDeleted: query.includeDeleted,
      ...(cursor === undefined ? {} : { cursor }),
      limit: ENTRY_PAGE_SIZE,
    },
    signal === undefined ? undefined : { signal },
  );
}

/**
 * 条目分页状态：筛选条件变化即回第一页；失败只提示、不清空列表也不丢游标。
 *
 * @param query - 策略 id、当前生效条件与失败回退文案
 * @returns 当前页条目、下一页游标、忙碌态与翻页回调
 */
function useEntryPage({ policyId, kind, includeDeleted, filters, errorText }: EntryPageQuery): {
  entries: PolicyEntry[];
  cursor: string | null;
  busy: boolean;
  loadMore: () => Promise<void>;
} {
  const [entries, setEntries] = useState<PolicyEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- 条件变化即置忙碌态
    setBusy(true);
    void (async () => {
      try {
        const page = await fetchEntryPage(
          { policyId, kind, includeDeleted, filters, errorText },
          undefined,
          controller.signal,
        );
        if (cancelled) return;
        setEntries(page.items);
        setCursor(page.nextCursor);
      } catch (e) {
        if (cancelled) return;
        // 列表与游标不动：用户可用同一条件重试，不会看到半页混杂结果
        toastError(e, errorText);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [errorText, filters, includeDeleted, kind, policyId]);

  const loadMore = useCallback(async () => {
    if (cursor === null || busy) return;
    setBusy(true);
    try {
      const page = await fetchEntryPage(
        { policyId, kind, includeDeleted, filters, errorText },
        cursor,
      );
      setEntries((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (e) {
      // 游标保留，可重试同一页
      toastError(e, errorText);
    } finally {
      setBusy(false);
    }
  }, [busy, cursor, errorText, filters, includeDeleted, kind, policyId]);

  return { entries, cursor, busy, loadMore };
}

/** 类型筛选行（列表 kind + 墓碑开关） */
function KindToolbar({
  kind,
  onKindChange,
  includeDeleted,
  onIncludeDeletedChange,
  content,
}: {
  kind: KindFilter;
  onKindChange: (kind: KindFilter) => void;
  includeDeleted: boolean;
  onIncludeDeletedChange: (includeDeleted: boolean) => void;
  content: PolicyDetailContent;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(["all", "blacklist", "whitelist"] as const).map((value) => (
        <Button
          key={value}
          size="sm"
          variant={kind === value ? "default" : "outline"}
          onClick={() => onKindChange(value)}
        >
          {value === "all"
            ? content.filterAll.value
            : value === "blacklist"
              ? content.kindBlacklist.value
              : content.kindWhitelist.value}
        </Button>
      ))}
      <div className="ml-auto flex items-center gap-2">
        <Checkbox
          id="policy-entries-include-deleted"
          checked={includeDeleted}
          onCheckedChange={(next) => onIncludeDeletedChange(next === true)}
        />
        <Label htmlFor="policy-entries-include-deleted">{content.includeDeleted.value}</Label>
      </div>
    </div>
  );
}

/** 条目区：筛选条件变化即回到第一页，失败保留原列表 */
export function PolicyEntriesPanel({
  policyId,
  counts,
  content,
  format,
  errorText,
}: PolicyEntriesPanelProps): React.ReactNode {
  const [kind, setKind] = useState<KindFilter>("all");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [filters, setFilters] = useState<EntriesFilters>({ ...EMPTY_ENTRY_FILTERS });
  const { entries, cursor, busy, loadMore } = useEntryPage({
    policyId,
    kind,
    includeDeleted,
    filters,
    errorText,
  });

  return (
    <section className="space-y-3">
      <KindToolbar
        kind={kind}
        onKindChange={setKind}
        includeDeleted={includeDeleted}
        onIncludeDeletedChange={setIncludeDeleted}
        content={content}
      />
      <EntriesFilterBar filters={filters} busy={busy} content={content} onChange={setFilters} />
      <EntriesSection
        entries={entries}
        counts={counts}
        nextCursor={cursor}
        busy={busy}
        content={content}
        format={format}
        onLoadMore={() => void loadMore()}
      />
    </section>
  );
}
