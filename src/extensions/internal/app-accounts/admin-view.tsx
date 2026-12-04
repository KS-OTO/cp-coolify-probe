/**
 * A12「APP 用户」列表视图（内部层客户端组件）。
 *
 * 数据源：`appAccountsAdmin.list`（权限 `internal:app-accounts:view`）。
 * URL 为筛选/分页唯一真源：`q`(2~64) `consent` `policy` `from` `to` `sort`
 * `order` `cursor` 全在 searchParams——刷新可复现、可分享。
 *
 * 本页**零写操作**：破坏性动作需要设备/策略上下文，落在 A13/A14。
 */
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getLocalizedUrl, type Locale } from "intlayer";
import { useIntlayer, useLocale } from "next-intlayer";

import { ListCard, ListTable, ListToolbar } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Button } from "@/components/ui/button";
import { asEnum } from "@/db/rows";
import { client } from "@/lib/api/client";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { asRecord } from "@/lib/json";
import { displayText } from "@/lib/text";

import { AccountFilters, buildColumns, Header, type AdminViewContent } from "./admin-view-parts";
import { ADMIN_APP_ACCOUNTS_DICT_KEY } from "./admin-view.content";

/** 每页条数（契约上限 50） */
const PAGE_SIZE = 20;

/** 自动续读页数上限（URL 带回 cursor 时按页重放到该位置） */
const MAX_REPLAY_PAGES = 10;

/** 列表行（`appAccountsAdmin.list` 输出项） */
export type AppAccountRow = Awaited<
  ReturnType<typeof client.appAccountsAdmin.list>
>["items"][number];

/** 列表输出 */
type ListResult = Awaited<ReturnType<typeof client.appAccountsAdmin.list>>;

/** 页面可读的筛选状态（全部来自 URL） */
export interface FilterState {
  q: string;
  consent: string;
  policy: string;
  from: string;
  to: string;
  sort: "lastAuthAt" | "createdAt";
  order: "asc" | "desc";
  cursor: string | null;
}

const CONSENT_VALUES = ["all", "granted", "revoked", "none"] as const;
const POLICY_VALUES = ["all", "active", "archived", "none"] as const;

/**
 * 从 searchParams 读取筛选状态（缺省/非法值回退默认）。
 *
 * @param params - 当前 searchParams
 * @returns 归一化后的筛选状态
 */
export function readFilters(params: URLSearchParams): FilterState {
  const sort = params.get("sort") === "createdAt" ? "createdAt" : "lastAuthAt";
  const order = params.get("order") === "asc" ? "asc" : "desc";
  const consent = params.get("consent") ?? "all";
  const policy = params.get("policy") ?? "all";
  return {
    q: params.get("q") ?? "",
    consent: (CONSENT_VALUES as readonly string[]).includes(consent) ? consent : "all",
    policy: (POLICY_VALUES as readonly string[]).includes(policy) ? policy : "all",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
    sort,
    order,
    cursor: params.get("cursor"),
  };
}

/**
 * 组装查询入参：空筛选不下发，`all` 转 undefined。
 *
 * @param filters - 筛选状态
 * @param cursor - 目标页游标（undefined 取首屏）
 */
export function toListInput(
  filters: FilterState,
  cursor?: string,
): Parameters<typeof client.appAccountsAdmin.list>[0] {
  return {
    ...(filters.q.length >= 2 ? { q: filters.q } : {}),
    ...(filters.consent === "all"
      ? {}
      : { consent: asEnum(filters.consent, ["granted", "revoked", "none"] as const, "granted") }),
    ...(filters.policy === "all"
      ? {}
      : { policy: asEnum(filters.policy, ["active", "archived", "none"] as const, "active") }),
    ...(filters.from ? { from: new Date(filters.from).toISOString() } : {}),
    ...(filters.to ? { to: new Date(filters.to).toISOString() } : {}),
    sort: filters.sort,
    order: filters.order,
    limit: PAGE_SIZE,
    ...(cursor ? { cursor } : {}),
  };
}

/**
 * 从首屏起逐页读取，直到覆盖 URL 上的 `cursor`（刷新续读）。
 *
 * @param filters - 筛选状态
 * @param signal - 取消信号
 * @returns 累计行、末页结果
 */
async function loadUntilCursor(
  filters: FilterState,
  signal: AbortSignal,
): Promise<{ items: AppAccountRow[]; last: ListResult }> {
  let result = await client.appAccountsAdmin.list(toListInput(filters), { signal });
  const items = [...result.items];
  let target = filters.cursor;
  for (let guard = 1; target && result.nextCursor && guard < MAX_REPLAY_PAGES; guard += 1) {
    const next = result.nextCursor;
    const matches = next === target;
    result = await client.appAccountsAdmin.list(toListInput(filters, next), { signal });
    items.push(...result.items);
    if (matches) break;
    target = result.nextCursor ?? target;
  }
  return { items, last: result };
}

/** 列表装载（URL 筛选 + 游标增量）。 */
function useAccountsListing(
  filters: FilterState,
  reloadKey: number,
  updateUrl: (patch: Record<string, string | null>) => void,
) {
  const [items, setItems] = useState<AppAccountRow[]>([]);
  const [listing, setListing] = useState<ListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const skipCursorFetch = useAccountsLoadEffect({
    filters,
    reloadKey,
    setItems,
    setListing,
    setLoading,
    setErrorCode,
  });
  const loadMore = useAccountsLoadMore({
    filters,
    listing,
    updateUrl,
    skipCursorFetch,
    setItems,
    setListing,
    setBusy,
    setErrorCode,
  });
  return { items, listing, loading, busy, errorCode, loadMore };
}

/** URL 筛选变化时整页装载（游标写回时跳过重放）。 */
function useAccountsLoadEffect({
  filters,
  reloadKey,
  setItems,
  setListing,
  setLoading,
  setErrorCode,
}: {
  filters: FilterState;
  reloadKey: number;
  setItems: (items: AppAccountRow[]) => void;
  setListing: (listing: ListResult) => void;
  setLoading: (loading: boolean) => void;
  setErrorCode: (code: string | null) => void;
}) {
  /** 加载更多写回 URL 游标时跳过整页重放（行已就地追加） */
  const skipCursorFetch = useRef(false);
  useEffect(() => {
    if (skipCursorFetch.current) {
      skipCursorFetch.current = false;
      return undefined;
    }
    const controller = new AbortController();
    let cancelled = false;
    // oxlint-disable-next-line react/set-state-in-effect -- URL 变化即进入加载态
    setLoading(true);
    void (async () => {
      try {
        const { items: rows, last } = await loadUntilCursor(filters, controller.signal);
        if (cancelled) return;
        setItems(rows);
        setListing(last);
        setErrorCode(null);
      } catch (e) {
        if (!cancelled) setErrorCode(displayText(asRecord(e)?.code, "INTERNAL_ERROR"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reloadKey 仅作重取触发器
  }, [filters, reloadKey, setErrorCode, setItems, setListing, setLoading]);
  return skipCursorFetch;
}

/** 加载更多（追加行并写回 URL 游标）。 */
function useAccountsLoadMore({
  filters,
  listing,
  updateUrl,
  skipCursorFetch,
  setItems,
  setListing,
  setBusy,
  setErrorCode,
}: {
  filters: FilterState;
  listing: ListResult | null;
  updateUrl: (patch: Record<string, string | null>) => void;
  skipCursorFetch: React.RefObject<boolean>;
  setItems: (updater: (prev: AppAccountRow[]) => AppAccountRow[]) => void;
  setListing: (listing: ListResult) => void;
  setBusy: (busy: boolean) => void;
  setErrorCode: (code: string | null) => void;
}) {
  return async () => {
    if (!listing?.nextCursor) return;
    setBusy(true);
    try {
      const used = listing.nextCursor;
      const next = await client.appAccountsAdmin.list(toListInput(filters, used));
      setItems((prev) => [...prev, ...next.items]);
      setListing(next);
      if (used !== filters.cursor) skipCursorFetch.current = true;
      updateUrl({ cursor: used });
    } catch (e) {
      const code = asRecord(e).code;
      setErrorCode(typeof code === "string" ? code : "INTERNAL_ERROR");
    } finally {
      setBusy(false);
    }
  };
}

/** 状态页公共外壳（页头 + 内容）。 */
function AccountsStateShell({
  content,
  locale,
  children,
}: {
  content: AdminViewContent;
  locale: Locale;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="space-y-6">
      <Header content={content} locale={locale} />
      {children}
    </div>
  );
}

/** 空态视图：按是否有筛选区分无结果/空数据。 */
function AccountsEmpty({
  filters,
  content,
  locale,
  onClearFilters,
}: {
  filters: FilterState;
  content: AdminViewContent;
  locale: Locale;
  onClearFilters: () => void;
}): React.ReactNode {
  const filtered =
    filters.q ||
    filters.consent !== "all" ||
    filters.policy !== "all" ||
    filters.from ||
    filters.to;
  return (
    <AccountsStateShell content={content} locale={locale}>
      <EmptyState
        type={filtered ? "no-result" : "empty"}
        title={(filtered ? content.noResultTitle : content.emptyTitle).value}
        description={(filtered ? content.noResultDesc : content.emptyDesc).value}
        action={
          filtered ? (
            <Button variant="outline" onClick={onClearFilters}>
              {content.clearFilters.value}
            </Button>
          ) : undefined
        }
      />
    </AccountsStateShell>
  );
}

/** 列表四类状态视图（加载 / 禁止 / 错误 / 空）。 */
function renderAccountsState({
  loading,
  errorCode,
  items,
  filters,
  content,
  locale,
  onRetry,
  onClearFilters,
}: {
  loading: boolean;
  errorCode: string | null;
  items: AppAccountRow[];
  filters: FilterState;
  content: AdminViewContent;
  locale: Locale;
  onRetry: () => void;
  onClearFilters: () => void;
}): React.ReactNode {
  if (loading) {
    return (
      <AccountsStateShell content={content} locale={locale}>
        <LoadingState loading error={null} isEmpty={false} />
      </AccountsStateShell>
    );
  }
  if (errorCode === "FORBIDDEN") {
    return (
      <AccountsStateShell content={content} locale={locale}>
        <EmptyState
          type="forbidden"
          title={content.forbiddenTitle.value}
          description={content.forbiddenDesc.value}
        />
      </AccountsStateShell>
    );
  }
  if (errorCode) {
    return (
      <AccountsStateShell content={content} locale={locale}>
        <EmptyState
          type="error"
          title={content.errorTitle.value}
          description={content.errorDesc.value}
          action={
            <Button variant="outline" onClick={onRetry}>
              {content.retry.value}
            </Button>
          }
        />
      </AccountsStateShell>
    );
  }
  if (items.length > 0) return null;
  return (
    <AccountsEmpty
      filters={filters}
      content={content}
      locale={locale}
      onClearFilters={onClearFilters}
    />
  );
}

/** A12 列表主体（需在 Suspense 内，使用 useSearchParams） */
// oxlint-disable-next-line complexity, max-lines-per-function -- 页面容器：URL 驱动筛选 + 增量游标装载 + 四类空态共享同一套 state，拆分会把状态拆散
function AppAccountsList(): React.ReactNode {
  const content = contractInput<AdminViewContent>(useIntlayer(ADMIN_APP_ACCOUNTS_DICT_KEY));
  const { locale } = useLocale();
  const format = useAppFormatter();
  const router = useRouter();
  const params = useSearchParams();
  // URL 是唯一真源：字符串不变则 filters 引用稳定，effect 依赖可整体比对
  const search = params.toString();
  const filters = useMemo(() => readFilters(new URLSearchParams(search)), [search]);
  const [reloadKey, setReloadKey] = useState(0);

  const updateUrl = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      router.replace(`?${next.toString()}`, { scroll: false });
    },
    [params, router],
  );

  /** 表头点击：同列翻转方向，换列回到最新优先；排序变化重置游标 */
  const toggleSort = useCallback(
    (key: string) => {
      if (key !== "lastAuthAt" && key !== "createdAt") return;
      const order = filters.sort === key && filters.order === "desc" ? "asc" : "desc";
      updateUrl({ sort: key, order, cursor: null });
    },
    [filters.sort, filters.order, updateUrl],
  );

  const { items, listing, loading, busy, errorCode, loadMore } = useAccountsListing(
    filters,
    reloadKey,
    updateUrl,
  );
  const [searchDraft, setSearchDraft] = useState(filters.q);
  // 外部输入同步：URL 的 q 变化时在渲染期回填草稿（避免 effect 内 setState）
  const [lastSyncedQ, setLastSyncedQ] = useState(filters.q);
  if (filters.q !== lastSyncedQ) {
    setLastSyncedQ(filters.q);
    setSearchDraft(filters.q);
  }

  const submitSearch = () => {
    const q = searchDraft.trim();
    updateUrl({ q: q.length >= 2 ? q : null, cursor: null });
  };

  const clearFilters = () => router.replace("?", { scroll: false });

  const stateView = renderAccountsState({
    loading,
    errorCode,
    items,
    filters,
    content,
    locale,
    onRetry: () => setReloadKey((key) => key + 1),
    onClearFilters: clearFilters,
  });
  if (stateView) return stateView;

  const columns = buildColumns({ content, format, locale });
  const total = listing?.total ?? items.length;
  const totalText = listing?.totalCapped
    ? `${total}${content.totalCappedSuffix.value}`
    : String(total);

  return (
    <div className="space-y-6">
      <Header content={content} locale={locale} />
      <ListCard>
        <div className="space-y-4">
          <ListToolbar
            searchValue={searchDraft}
            searchPlaceholder={content.searchPlaceholder.value}
            onSearchChange={setSearchDraft}
            onSubmitSearch={submitSearch}
            onReset={clearFilters}
          >
            <AccountFilters filters={filters} content={content} onFilterChange={updateUrl} />
          </ListToolbar>

          <ListTable
            columns={columns}
            rows={items}
            rowKey={(row) => row.accountId}
            sort={{ key: filters.sort, order: filters.order }}
            onSortChange={toggleSort}
            onRowClick={(row) =>
              router.push(getLocalizedUrl(`/admin/app-accounts/${row.accountId}`, locale))
            }
          />

          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {content.totalCount.value} {totalText}
            </p>
            {listing?.nextCursor ? (
              <Button variant="outline" disabled={busy} onClick={() => void loadMore()}>
                {content.loadMore.value}
              </Button>
            ) : null}
          </div>
        </div>
      </ListCard>
    </div>
  );
}

/** A12 页面视图（Suspense 包裹，供路由页直接渲染） */
export function AppAccountsView(): React.ReactNode {
  return (
    <Suspense fallback={<LoadingState loading error={null} isEmpty={false} />}>
      <AppAccountsList />
    </Suspense>
  );
}
