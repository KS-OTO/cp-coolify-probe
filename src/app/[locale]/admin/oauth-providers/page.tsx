"use client";

import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import { getLocalizedUrl } from "intlayer";
import { CircleAlert, Plus } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import {
  adminCreateOAuthProvider,
  adminDeleteOAuthProvider,
  adminListOAuthProviders,
  adminUpdateOAuthProvider,
} from "@/actions/oauth-providers";
import {
  AdminPageHeader,
  ListTable,
  RowActions,
  runListAction,
  type ListColumn,
  type RowAction,
} from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { contractInput } from "@/lib/contract/input";

import { OAuthListCard, useDeleteConfirm, useLoadOnce, useStatusPatch } from "./oauth-page-parts";
import {
  EMPTY_PROVIDER_FORM,
  toEditForm,
  type ProviderForm,
  type ProviderItem,
} from "./oauth-provider-form";
import { OAuthProviderWizard, type WizardSubmitOutcome } from "./oauth-provider-wizard";

/** 页面异步状态（loading/saving/togglingId/loadError/forbidden 同生命周期，合并防遗漏） */
interface ProviderPageStatus {
  loading: boolean;
  saving: boolean;
  togglingId: string | null;
  loadError: boolean;
  /** 权限不足（渲染禁止访问空态，不提供重试） */
  forbidden: boolean;
}

const INITIAL_PROVIDER_STATUS: ProviderPageStatus = {
  loading: true,
  saving: false,
  togglingId: null,
  loadError: false,
  forbidden: false,
};

export default function OAuthProviderPage() {
  const content = useIntlayer("admin-oauth-providers");
  const shared = useIntlayer("admin-pages");
  const { locale } = useLocale();

  const [items, setItems] = useState<ProviderItem[]>([]);
  const [form, setForm] = useState<ProviderForm>(EMPTY_PROVIDER_FORM);
  const [status, updateStatus] = useStatusPatch<ProviderPageStatus>(INITIAL_PROVIDER_STATUS);

  const queryFailed = shared["admin-pages.queryFailed"];

  /** 局部更新表单字段（保持 setForm 单一来源；向导切换步骤不会重置） */
  const updateForm = useCallback(
    (patch: Partial<ProviderForm>) => setForm((prev) => ({ ...prev, ...patch })),
    [],
  );

  /** 加载提供方列表 */
  const load = useCallback(async () => {
    updateStatus({ loading: true, loadError: false, forbidden: false });
    try {
      const res = await adminListOAuthProviders();
      if (res.ok) {
        setItems(contractInput<ProviderItem[] | null>(res.data) ?? []);
      } else {
        const forbidden = res.error?.code === "FORBIDDEN";
        updateStatus({ loadError: true, forbidden });
        if (!forbidden) toast.error(res.error?.message ?? queryFailed);
      }
    } catch {
      updateStatus({ loadError: true, forbidden: false });
      toast.error(queryFailed);
    } finally {
      updateStatus({ loading: false });
    }
  }, [queryFailed, updateStatus]);

  useLoadOnce(load);

  /** 删除确认交互（公共层单一来源：目标选中 → 二次确认 → 执行 + 刷新） */
  const deletion = useDeleteConfirm<ProviderItem>({
    remove: (target) => adminDeleteOAuthProvider(target.id),
    title: content.confirmDelete,
    confirmLabel: content.actionDelete,
    targetName: (target) => target.name,
    successText: content.msgDeleted,
    failureText: content.msgDeleteFailed,
    reload: () => {
      void load();
    },
  });

  /** 打开新建对话框 */
  const openCreate = () => {
    setForm({ ...EMPTY_PROVIDER_FORM, open: true });
  };

  /** 打开编辑对话框（clientSecret 留空表示不修改） */
  const openEdit = (item: ProviderItem) => {
    setForm(toEditForm(item));
  };

  /** 关闭向导（不清空已填值，供未保存确认后的丢弃路径使用） */
  const closeWizard = useCallback(() => {
    setForm((prev) => ({ ...prev, open: false }));
  }, []);

  /**
   * 提交（第 4 步触发）：失败返回 error 让向导停留本步并展示。
   *
   * @param values - 向导校验后的提交参数
   */
  const handleSave = async (values: Record<string, unknown>): Promise<WizardSubmitOutcome> => {
    const editItem = form.item;
    updateStatus({ saving: true });
    try {
      const res = editItem
        ? await adminUpdateOAuthProvider(editItem.id, values)
        : await adminCreateOAuthProvider({ ...values, providerId: form.providerId.trim() });
      if (!res.ok) {
        const message = res.error?.message ?? content.msgSaveFailed;
        toast.error(message);
        return { error: message };
      }
      toast.success(editItem ? content.msgUpdated : content.msgCreated);
      closeWizard();
      void load();
      return {};
    } catch {
      toast.error(content.msgSaveFailed);
      return { error: content.msgSaveFailed };
    } finally {
      updateStatus({ saving: false });
    }
  };

  /** 列表内启停开关 */
  const handleToggleEnabled = async (item: ProviderItem, next: boolean) => {
    updateStatus({ togglingId: item.id });
    await runListAction({
      run: () => adminUpdateOAuthProvider(item.id, { enabled: next }),
      successText: next ? content.statusEnabled : content.statusDisabled,
      failureText: content.msgSaveFailed,
      onSuccess: () => void load(),
      onSettled: () => updateStatus({ togglingId: null }),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={content.title}
        action={
          <Button onClick={openCreate}>
            <Plus className="mr-2 size-4" aria-hidden="true" />
            {content.newProvider}
          </Button>
        }
      />

      <Alert>
        <CircleAlert className="size-4" aria-hidden="true" />
        <AlertTitle>{content.alertInfo}</AlertTitle>
      </Alert>

      <ProviderTableCard
        items={items}
        loading={status.loading}
        forbidden={status.forbidden}
        loadError={status.loadError}
        togglingId={status.togglingId}
        locale={locale}
        onRetry={() => void load()}
        onToggle={(item, next) => void handleToggleEnabled(item, next)}
        onEdit={openEdit}
        onRequestDelete={deletion.request}
      />

      {/* 仅打开时挂载：每次打开都是干净的第 1 步，关闭即卸载 */}
      {form.open ? (
        <OAuthProviderWizard
          open
          form={form}
          saving={status.saving}
          onChange={updateForm}
          onClose={closeWizard}
          onSubmit={handleSave}
        />
      ) : null}

      {deletion.dialog}
    </div>
  );
}

/** 提供方表格卡片属性 */
interface ProviderTableCardProps {
  /** 提供方列表 */
  items: ProviderItem[];
  /** 是否加载中 */
  loading: boolean;
  /** 查询失败（渲染持久错误 + 重试，不伪装空数据） */
  loadError: boolean;
  /** 权限不足（渲染禁止访问空态，无重试） */
  forbidden: boolean;
  /** 正在启停的提供方 id */
  togglingId: string | null;
  /** 当前语言 */
  locale: string;
  /** 错误重试 */
  onRetry: () => void;
  /** 启停回调 */
  onToggle: (item: ProviderItem, next: boolean) => void;
  /** 编辑回调 */
  onEdit: (item: ProviderItem) => void;
  /** 删除请求回调 */
  onRequestDelete: (item: ProviderItem) => void;
}

/**
 * 提供方表格卡片（错误重试 / 加载 / 空态 / 数据四态）。
 *
 * @param props - 组件属性
 */
function ProviderTableCard(props: ProviderTableCardProps): ReactNode {
  const { items, loading, loadError, forbidden, onRetry } = props;
  const shared = useIntlayer("admin-pages");
  if (forbidden) {
    return (
      <OAuthListCard loading={false}>
        <EmptyState type="forbidden" fullscreen={false} />
      </OAuthListCard>
    );
  }
  if (loadError) {
    // P1 体验审查：查询失败显示持久错误 + 重试，不伪装空数据
    return (
      <OAuthListCard loading={false}>
        <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-muted-foreground">
          <span>{shared["admin-pages.queryFailed"]}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {shared["admin-pages.retry"] ?? "重试"}
          </Button>
        </div>
      </OAuthListCard>
    );
  }
  return (
    <OAuthListCard loading={loading}>
      {items.length === 0 ? (
        <EmptyState type="empty" fullscreen={false} />
      ) : (
        <ProviderTable {...props} />
      )}
    </OAuthListCard>
  );
}

/**
 * 提供方表格（7 列；操作列复用公共层 {@link RowActions}）。
 *
 * @param props - 组件属性
 */
function ProviderTable({
  items,
  togglingId,
  locale,
  onToggle,
  onEdit,
  onRequestDelete,
}: ProviderTableCardProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const columns: Array<ListColumn<ProviderItem>> = [
    {
      key: "name",
      header: content.colName,
      cellClassName: "font-medium",
      render: (p) => p.name,
    },
    {
      key: "providerId",
      header: content.colProviderId,
      cellClassName: "font-mono text-xs",
      render: (p) => p.providerId,
    },
    {
      key: "type",
      header: content.colType,
      render: (p) => <Badge variant="outline">{p.type.toUpperCase()}</Badge>,
    },
    {
      key: "clientId",
      header: content.colClientId,
      cellClassName: "max-w-44 truncate font-mono text-xs text-muted-foreground",
      render: (p) => p.clientId,
    },
    {
      key: "status",
      header: content.colStatus,
      render: (p) => (
        <Switch
          checked={p.enabled}
          disabled={togglingId === p.id}
          onCheckedChange={(next) => onToggle(p, next)}
          aria-label={p.enabled ? content.statusEnabled : content.statusDisabled}
        />
      ),
    },
    {
      key: "sortOrder",
      header: content.colSortOrder,
      cellClassName: "text-sm",
      render: (p) => p.sortOrder,
    },
    {
      key: "actions",
      header: content.colActions,
      align: "right",
      render: (p) => (
        <ProviderRowActions
          item={p}
          locale={locale}
          onEdit={onEdit}
          onRequestDelete={onRequestDelete}
        />
      ),
    },
  ];
  return <ListTable columns={columns} rows={items} rowKey={(p) => p.id} />;
}

/** 提供方行内操作属性 */
interface ProviderRowActionsProps {
  /** 行数据 */
  item: ProviderItem;
  /** 当前语言（角色规则入口本地化） */
  locale: string;
  /** 编辑回调 */
  onEdit: (item: ProviderItem) => void;
  /** 删除请求回调 */
  onRequestDelete: (item: ProviderItem) => void;
}

/**
 * 提供方行内操作：角色规则（仅支持角色的源）/ 编辑 / 删除。
 *
 * @param props - 组件属性
 */
function ProviderRowActions({
  item,
  locale,
  onEdit,
  onRequestDelete,
}: ProviderRowActionsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const actions: RowAction[] = [];
  if (item.supportsRoles) {
    actions.push({
      key: "roleRules",
      label: content.actionRoleRules,
      // OCR-M1：带 locale 前缀的真实导航（raw <a> 会经 302 重定向落错 locale）
      href: getLocalizedUrl(`/admin/oauth-providers/${item.providerId}/roles`, locale),
      variant: "ghost",
    });
  }
  actions.push(
    { key: "edit", label: content.actionEdit, onClick: () => onEdit(item), variant: "ghost" },
    {
      key: "delete",
      label: content.actionDelete,
      onClick: () => onRequestDelete(item),
      variant: "ghost",
      destructive: true,
    },
  );
  return <RowActions actions={actions} />;
}
