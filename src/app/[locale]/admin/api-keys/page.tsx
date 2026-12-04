"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

import { Search } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import {
  adminDeleteApiKey,
  adminListApiKeys,
  adminRenewApiKey,
  adminRevokeApiKey,
} from "@/actions/api-keys";
import { useApiKeyDelete, useApiKeyRenew, useApiKeyRevoke } from "@/components/admin/api-keys-view";
import {
  ListCard,
  ListPagination,
  ListTable,
  RowActions,
  type ListColumn,
} from "@/components/admin/list-layout";
import { AdminQueryErrorState } from "@/components/admin/query-error-state";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import StatusTag from "@/components/semantic/StatusTag";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter, type UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { useUrlFilters } from "@/lib/ui/use-url-filters";

/** Admin 全平台 API Key 列表项（Server Action 返回，不含 keyHash/明文） */
interface AdminApiKeyItem {
  id: string;
  /** 归属类型：default=用户级；organization=组织级 */
  configId: "default" | "organization";
  /** 归属引用 ID（default=用户 ID；organization=组织 ID） */
  referenceId: string;
  /** 官方 metadata.createdBy（可空） */
  createdBy: string | null;
  /** 组织 ID（仅 organization） */
  organizationId: string | null;
  /** 组织名称（组织缺失为 null） */
  organizationName: string | null;
  /** 归属人：default=所有者；organization=签发人 */
  owner: { id: string; name: string; email: string | null } | null;
  name: string;
  prefix: string;
  status: "active" | "revoked";
  /** 创建来源（#137：manual=面板会话操作，api=REST 端点自助创建） */
  createdVia: "manual" | "api";
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

/** 每页条数 */
const PAGE_SIZE = 20;

/** 列表 URL 参数缺省值（键集合即白名单） */
const API_KEY_LIST_DEFAULTS = { page: "1", search: "" } as const;

/** URL 页码 → 正整数（非法值回落第 1 页） */
function toApiKeyPage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** 展示态：库内只有 active/revoked，过期由 `expiresAt` 派生（#136）。 */
type ApiKeyDisplayStatus = "active" | "revoked" | "expired";

/**
 * 派生展示态：吊销优先于过期（已吊销的 Key 即使过期也只显示已吊销）。
 *
 * @param item - 列表行
 * @param now - 当前时刻（毫秒；测试可注入）
 * @returns 展示态
 */
function resolveKeyStatus(item: AdminApiKeyItem, now: number = Date.now()): ApiKeyDisplayStatus {
  if (item.status === "revoked") return "revoked";
  if (item.expiresAt !== null && new Date(item.expiresAt).getTime() <= now) return "expired";
  return "active";
}

/** 搜索表单属性 */
interface SearchFormProps {
  /** 搜索草稿值 */
  draft: string;
  /** 草稿变更 */
  onDraftChange: (value: string) => void;
  /** 提交搜索 */
  onSubmit: (e: SubmitEvent<HTMLFormElement>) => void;
}

/**
 * 搜索表单（用户名 / 邮箱 / Key 名称 / 前缀）。
 *
 * @param props - 组件属性
 */
function AdminApiKeySearchForm({ draft, onDraftChange, onSubmit }: SearchFormProps): ReactNode {
  const content = useIntlayer("admin-api-keys");
  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-sm items-center gap-2">
      <Input
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        placeholder={content.searchPlaceholder}
        className="flex-1"
      />
      <Button type="submit" variant="outline" size="icon" aria-label={content.searchAria}>
        <Search className="size-4" aria-hidden="true" />
      </Button>
    </form>
  );
}

/** API Key 表格属性 */
interface AdminApiKeyTableProps {
  /** 列表数据 */
  items: AdminApiKeyItem[];
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 吊销入口 */
  onRevoke: (item: AdminApiKeyItem) => void;
  /** 删除入口（仅已吊销行，#135） */
  onDelete: (item: AdminApiKeyItem) => void;
  /** 续期入口（active / expired 行，#136） */
  onRenew: (item: AdminApiKeyItem) => void;
}
/**
 * API Key 表格（全平台用户维度；操作列复用公共层 {@link RowActions}）。
 *
 * 仅 active / expired 行可吊销；revoked 行可物理删除（#135）；过期由 `expiresAt`
 * 派生（#136），库内不落新的 status 值。
 *
 * @param props - 组件属性
 */
function AdminApiKeyTable({
  items,
  formatDate,
  onRevoke,
  onDelete,
  onRenew,
}: AdminApiKeyTableProps): ReactNode {
  const content = useIntlayer("admin-api-keys");
  const columns: Array<ListColumn<AdminApiKeyItem>> = [
    {
      key: "ownerType",
      header: content.colOwnerType,
      render: (item) => (
        <Badge variant={item.configId === "organization" ? "secondary" : "outline"}>
          {item.configId === "organization" ? content.ownerOrganization : content.ownerUser}
        </Badge>
      ),
    },
    {
      key: "owner",
      header: content.colOwner,
      render: (item) =>
        item.configId === "organization" ? (
          <div className="flex flex-col">
            <span className="font-medium">{item.organizationName ?? item.referenceId}</span>
            <span className="text-xs text-muted-foreground">
              {content.creatorLabel}:{" "}
              {/* 官方客户端（authClient.apiKey.create）签发的组织 Key 不会写
                  metadata.createdBy，服务端无法可信归因——明确占位而非拿 orgId 冒充。 */}
              {item.owner?.name ?? item.createdBy ?? content.creatorUnknown}
            </span>
          </div>
        ) : (
          <div className="flex flex-col">
            <span className="font-medium">{item.owner?.name ?? content.ownerUnknown}</span>
            {item.owner?.email ? (
              <span className="text-xs text-muted-foreground">{item.owner.email}</span>
            ) : null}
          </div>
        ),
    },
    {
      key: "name",
      header: content.colName,
      cellClassName: "font-medium",
      render: (item) => item.name,
    },
    {
      key: "prefix",
      header: content.colPrefix,
      cellClassName: "font-mono text-xs",
      render: (item) => item.prefix,
    },
    {
      key: "status",
      header: content.colStatus,
      render: (item) => {
        const status = resolveKeyStatus(item);
        if (status === "revoked") {
          return <StatusTag status="disabled" text={content.statusRevoked} />;
        }
        if (status === "expired") {
          return <StatusTag status="pending" text={content.statusExpired} />;
        }
        return <StatusTag status="success" text={content.statusActive} />;
      },
    },
    {
      key: "createdVia",
      header: content.colCreatedVia,
      cellClassName: "text-sm text-muted-foreground",
      render: (item) =>
        item.createdVia === "api" ? content.createdViaApi : content.createdViaManual,
    },
    {
      key: "createdAt",
      header: content.colCreatedAt,
      cellClassName: "text-sm text-muted-foreground",
      render: (item) => formatDate(new Date(item.createdAt), { dateStyle: "medium" }),
    },
    {
      key: "expires",
      header: content.colExpires,
      cellClassName: "text-sm text-muted-foreground",
      render: (item) =>
        item.expiresAt
          ? formatDate(new Date(item.expiresAt), { dateStyle: "medium" })
          : content.neverExpires,
    },
    {
      key: "lastUsed",
      header: content.colLastUsed,
      cellClassName: "text-sm text-muted-foreground",
      render: (item) =>
        item.lastUsedAt
          ? formatDate(new Date(item.lastUsedAt), { dateStyle: "medium", timeStyle: "short" })
          : content.neverUsed,
    },
    {
      key: "actions",
      header: content.colActions,
      align: "right",
      render: (item) => {
        const status = resolveKeyStatus(item);
        if (status === "revoked") {
          return (
            <RowActions
              actions={[
                {
                  key: "delete",
                  label: content.actionDelete,
                  onClick: () => onDelete(item),
                  variant: "ghost",
                  destructive: true,
                },
              ]}
            />
          );
        }
        return (
          <RowActions
            actions={[
              {
                key: "revoke",
                label: content.actionRevoke,
                onClick: () => onRevoke(item),
                variant: "ghost",
                destructive: true,
              },
              {
                key: "renew",
                label: content.actionRenew,
                onClick: () => onRenew(item),
                variant: "ghost",
              },
            ]}
          />
        );
      },
    },
  ];
  return <ListTable columns={columns} rows={items} rowKey={(item) => item.id} />;
}

/** 拉取全平台 Key 列表页数据 */
async function fetchAdminApiKeys(
  page: number,
  search: string,
): Promise<
  | { ok: true; data: { items: AdminApiKeyItem[]; total: number } }
  | { ok: false; code: string | null }
> {
  try {
    const res = await adminListApiKeys({
      page,
      pageSize: PAGE_SIZE,
      search: search.trim() || undefined,
    });
    if (res.ok) {
      return {
        ok: true,
        data: contractInput<{ items: AdminApiKeyItem[]; total: number }>(res.data),
      };
    }
    return { ok: false, code: res.error?.code ?? null };
  } catch {
    return { ok: false, code: null };
  }
}

/**
 * A06 Admin API Key 管理页。
 *
 * - 列表：用户/名称/前缀/状态（StatusTag）/过期时间/最近使用/操作
 * - 搜索（用户名/邮箱/Key 名称/前缀）可选
 * - 吊销：AlertDialog 二次确认（仅 active 行可操作）
 * - 三态：LoadingState 骨架屏 / EmptyState / 错误态 + onRetry
 *
 * @returns API Key 管理页 JSX
 */
export default function AdminApiKeysPage() {
  const content = useIntlayer("admin-api-keys");
  const { formatDate } = useAppFormatter();

  const [items, setItems] = useState<AdminApiKeyItem[]>([]);
  const [total, setTotal] = useState(0);
  const { filters, apply } = useUrlFilters("/admin/api-keys", API_KEY_LIST_DEFAULTS);
  const page = toApiKeyPage(filters.page);
  const search = filters.search ?? "";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(search);

  /** 加载全平台 Key 列表 */
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setErrorCode(null);
    const result = await fetchAdminApiKeys(page, search);
    if (result.ok) {
      setItems(result.data.items);
      setTotal(result.data.total);
    } else {
      setError(content.msgLoadFailed);
      setErrorCode(result.code);
    }
    setLoading(false);
  }, [page, search, content.msgLoadFailed]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  /** 吊销确认交互（公共层单一来源：目标选中 → 二次确认 → 执行 + 刷新） */
  const revocation = useApiKeyRevoke({
    dictionary: "admin-api-keys",
    revoke: (id) => adminRevokeApiKey({ id }),
    successText: content.msgRevoked,
    failureText: content.msgRevokeFailed,
    reload: () => {
      void load();
    },
  });

  /** 删除确认交互（仅已吊销行，#135） */
  const deletion = useApiKeyDelete({
    dictionary: "admin-api-keys",
    remove: (id) => adminDeleteApiKey({ id }),
    successText: content.msgDeleted,
    failureText: content.msgDeleteFailed,
    reload: () => {
      void load();
    },
  });

  /** 续期确认交互（#136） */
  const renewal = useApiKeyRenew({
    dictionary: "admin-api-keys",
    renew: (id) => adminRenewApiKey({ id }),
    successText: content.msgRenewed,
    failureText: content.msgRenewFailed,
    reload: () => {
      void load();
    },
  });

  /** 提交搜索：回到第一页 */
  const handleSearchSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    apply({ page: "1", search: searchDraft.trim() });
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilter = search !== "";
  const showTable = !loading && error === null && items.length > 0;
  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{content.title}</h1>
      </div>
      <AdminApiKeySearchForm
        draft={searchDraft}
        onDraftChange={setSearchDraft}
        onSubmit={handleSearchSubmit}
      />
      <ListCard className="space-y-4">
        {showTable ? (
          <AdminApiKeyTable
            items={items}
            formatDate={formatDate}
            onRevoke={revocation.request}
            onDelete={deletion.request}
            onRenew={renewal.request}
          />
        ) : errorCode === "FORBIDDEN" ? (
          <AdminQueryErrorState error={error ?? content.msgLoadFailed} code={errorCode} />
        ) : (
          <LoadingState
            loading={loading}
            error={error}
            isEmpty={items.length === 0 && !hasFilter}
            onRetry={load}
            skeletonRows={6}
          >
            {hasFilter ? <EmptyState type="no-result" fullscreen={false} /> : null}
          </LoadingState>
        )}
        <ListPagination
          page={page}
          totalPages={totalPages}
          onPageChange={(next) => apply({ page: String(next) })}
          hidden={!showTable}
        />
      </ListCard>
      {revocation.dialog}
      {deletion.dialog}
      {renewal.dialog}
    </div>
  );
}
