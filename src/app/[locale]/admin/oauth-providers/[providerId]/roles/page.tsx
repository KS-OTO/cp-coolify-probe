/**
 * OAuth 角色规则页（契约 v2.2 §4.1 / C2-01~05）。
 *
 * - 规则列表（externalRole/access/mappedRole）
 * - 新建/编辑规则（access Select + mappedRole Select，数据源 = 角色目录）
 * - 「同步角色」：聚合已登录用户外部角色 → 未配置高亮
 * - 删除规则 AlertDialog 确认
 * - supports_roles=false 源：入口隐藏（路由直达显示空态 + 引导）
 */
"use client";

import { useParams } from "next/navigation";
import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import { RefreshCw, Plus } from "lucide-react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminDeleteOAuthRoleRule,
  adminListOAuthRoleRules,
  adminSyncOAuthRoles,
  adminUpsertOAuthRoleRule,
} from "@/actions/oauth-role-rules";
import {
  AdminPageHeader,
  ListCard,
  ListTable,
  RowActions,
  runListAction,
  type ListColumn,
} from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabeledSelectField } from "@/components/ui/labeled-select-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { asEnum } from "@/db/rows";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { asRecord } from "@/lib/json";

import {
  FormDialogShell,
  OAuthListCard,
  useDeleteConfirm,
  useLoadOnce,
  useStatusPatch,
} from "../../oauth-page-parts";

interface RoleRuleItem {
  id: string;
  providerId: string;
  externalRole: string;
  access: "allowed" | "denied";
  mappedRole: string;
  note: string | null;
  createdAt: string;
}

/** 同步结果（discovered/unconfigured 角色清单） */
interface SyncResult {
  discoveredRoles: string[];
  unconfiguredRoles: string[];
}

/** 新建/编辑表单状态（联动变更合并为单一对象——react-doctor prefer-useReducer） */
interface RoleRuleForm {
  open: boolean;
  item: RoleRuleItem | null;
  externalRole: string;
  access: "allowed" | "denied";
  mappedRole: string;
}

const EMPTY_RULE_FORM: RoleRuleForm = {
  open: false,
  item: null,
  externalRole: "",
  access: "allowed",
  mappedRole: "normal-user",
};

/** 异步操作状态（loading/syncing/saving 同生命周期，合并防遗漏） */
interface RulePageStatus {
  loading: boolean;
  syncing: boolean;
  saving: boolean;
  forbidden: boolean;
}

/** 三路加载结果应用；规则加载失败时返回错误提示文案（由调用方 toast） */
function applyRuleLoadData(
  rulesRes: { ok: boolean; data?: unknown; error?: { message?: string } | null },
  providerRes: { ok: boolean; data?: unknown },
  rolesRes: { ok: boolean; data?: unknown },
  queryFailed: string,
  setters: {
    setRules: (rules: RoleRuleItem[]) => void;
    setSupportsRoles: (value: boolean) => void;
    setRoleOptions: (options: { name: string }[]) => void;
  },
): string | null {
  if (!rulesRes.ok) return rulesRes.error?.message ?? queryFailed;
  setters.setRules(contractInput<RoleRuleItem[]>(rulesRes.data ?? []));
  if (providerRes.ok && providerRes.data) {
    setters.setSupportsRoles(asRecord(providerRes.data).supportsRoles === true);
  }
  if (rolesRes.ok && rolesRes.data) {
    setters.setRoleOptions(contractInput<{ name: string }[]>(rolesRes.data ?? []));
  }
  return null;
}

const IDLE_STATUS: RulePageStatus = {
  loading: true,
  syncing: false,
  saving: false,
  forbidden: false,
};

export default function OAuthRoleRulesPage() {
  const content = useIntlayer("admin-oauth-role-rules");
  const shared = useIntlayer("admin-pages");
  // Next.js 16 App Router：路由参数不注入 props，经 useParams 获取（与 roles/[id] 一致）
  const params = useParams<{ providerId: string }>();
  const providerId = params.providerId;

  const [rules, setRules] = useState<RoleRuleItem[]>([]);
  const [supportsRoles, setSupportsRoles] = useState<boolean | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [status, updateStatus] = useStatusPatch<RulePageStatus>(IDLE_STATUS);
  const [form, setForm] = useState<RoleRuleForm>(EMPTY_RULE_FORM);
  /** 本地角色候选（OCR-M1：运行时从角色目录加载，替代硬编码预置集） */
  const [roleOptions, setRoleOptions] = useState<{ name: string }[]>([]);

  const queryFailed = shared["admin-pages.queryFailed"];

  /** 局部更新表单字段（保持 setForm 单一来源） */
  const updateForm = useCallback(
    (patch: Partial<RoleRuleForm>) => setForm((prev) => ({ ...prev, ...patch })),
    [],
  );

  /** 加载规则列表 + 提供方角色能力声明 + 角色目录 */
  const load = useCallback(async () => {
    updateStatus({ loading: true });
    try {
      const [rulesRes, providerRes, rolesRes] = await Promise.all([
        adminListOAuthRoleRules(providerId),
        import("@/actions/oauth-providers").then((m) =>
          m.adminGetOAuthProviderByProviderId(providerId),
        ),
        import("@/actions/roles").then((m) => m.adminListRoleOptions()),
      ]);
      const denied = !rulesRes.ok && rulesRes.error?.code === "FORBIDDEN";
      updateStatus({ forbidden: denied });
      if (denied) return;
      const ruleError = applyRuleLoadData(rulesRes, providerRes, rolesRes, queryFailed, {
        setRules,
        setSupportsRoles,
        setRoleOptions,
      });
      if (ruleError !== null) toast.error(ruleError);
    } catch {
      // OCR-M1：server action 传输/鉴权异常 → 持久错误提示（不永久 spinner）
      toast.error(queryFailed);
    } finally {
      updateStatus({ loading: false });
    }
  }, [providerId, queryFailed, updateStatus]);

  useLoadOnce(load);

  /** 删除确认交互（公共层单一来源：目标选中 → 二次确认 → 执行 + 刷新） */
  const deletion = useDeleteConfirm<RoleRuleItem>({
    remove: (target) => adminDeleteOAuthRoleRule(target.id),
    title: content.confirmDelete,
    confirmLabel: content.actionDelete,
    targetName: (target) => target.externalRole,
    successText: content.msgDeleted,
    failureText: content.msgDeleteFailed,
    reload: () => {
      void load();
    },
  });

  /** 同步第三方角色（只聚合清单，不自动写规则——红线 7） */
  const handleSync = async () => {
    updateStatus({ syncing: true });
    try {
      const res = await adminSyncOAuthRoles(providerId);
      if (res.ok) {
        const data = contractInput<SyncResult>(res.data);
        setSyncResult(data);
        if (data.unconfiguredRoles.length > 0) {
          toast.info(content.syncUnconfiguredHint);
        }
      } else {
        toast.error(res.error?.message ?? content.msgSyncFailed);
      }
    } catch {
      toast.error(content.msgSyncFailed);
    } finally {
      updateStatus({ syncing: false });
    }
  };

  /** 打开新建对话框 */
  const openCreate = () => {
    setForm({ ...EMPTY_RULE_FORM, open: true });
  };

  /** 打开编辑对话框 */
  const openEdit = (r: RoleRuleItem) => {
    setForm({
      open: true,
      item: r,
      externalRole: r.externalRole,
      access: r.access,
      mappedRole: r.mappedRole,
    });
  };

  /** 保存规则 */
  const handleSave = async () => {
    if (!form.externalRole.trim()) {
      toast.error(content.formExternalRoleRequired);
      return;
    }
    const editing = form.item;
    updateStatus({ saving: true });
    await runListAction({
      run: () =>
        adminUpsertOAuthRoleRule({
          providerId,
          externalRole: form.externalRole.trim(),
          access: form.access,
          mappedRole: form.mappedRole,
        }),
      successText: editing ? content.msgUpdated : content.msgCreated,
      failureText: content.msgSaveFailed,
      onSuccess: () => {
        setForm((prev) => ({ ...prev, open: false }));
        void load();
      },
      onSettled: () => updateStatus({ saving: false }),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={content.title}
        description={content.subtitle.replace("{providerId}", providerId)}
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void handleSync()} disabled={status.syncing}>
              <RefreshCw
                className={`mr-2 size-4 ${status.syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {content.syncRoles}
            </Button>
            <Button onClick={openCreate}>
              <Plus className="mr-2 size-4" aria-hidden="true" />
              {content.newRule}
            </Button>
          </div>
        }
      />

      {syncResult ? <RuleSyncResultCard syncResult={syncResult} /> : null}

      {status.forbidden ? (
        <OAuthListCard loading={false}>
          <EmptyState type="forbidden" fullscreen={false} />
        </OAuthListCard>
      ) : (
        <RoleRulesTable
          rules={rules}
          loading={status.loading}
          supportsRoles={supportsRoles}
          onEdit={openEdit}
          onRequestDelete={deletion.request}
        />
      )}

      <FormDialogShell
        open={form.open}
        title={form.item ? content.drawerEditTitle : content.drawerNewTitle}
        saveLabel={content.save}
        saving={status.saving}
        onOpenChange={(open) => updateForm({ open })}
        onSave={() => void handleSave()}
      >
        <RoleRuleFormFields form={form} roleOptions={roleOptions} onFieldChange={updateForm} />
      </FormDialogShell>

      {deletion.dialog}
    </div>
  );
}

/** 同步结果卡片：discovered/unconfigured 角色徽章（查找表 Set 避免循环内扫描） */
function RuleSyncResultCard({ syncResult }: { syncResult: SyncResult }): ReactNode {
  const content = useIntlayer("admin-oauth-role-rules");
  const unconfiguredSet = new Set(syncResult.unconfiguredRoles);
  return (
    <ListCard>
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="text-muted-foreground">{content.syncDiscovered}</span>
        {syncResult.discoveredRoles.length === 0 ? (
          <span className="text-muted-foreground">{content.syncEmpty}</span>
        ) : (
          syncResult.discoveredRoles.map((r) => (
            <Badge key={r} variant={unconfiguredSet.has(r) ? "destructive" : "outline"}>
              {r}
            </Badge>
          ))
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{content.syncHint}</p>
    </ListCard>
  );
}

/** 规则表格属性 */
interface RoleRulesTableProps {
  /** 规则列表 */
  rules: RoleRuleItem[];
  /** 是否加载中 */
  loading: boolean;
  /** 提供方是否支持角色（false 显示不支持引导；null 未加载未知） */
  supportsRoles: boolean | null;
  /** 编辑回调 */
  onEdit: (r: RoleRuleItem) => void;
  /** 删除请求回调 */
  onRequestDelete: (r: RoleRuleItem) => void;
}

/**
 * 规则表格（不支持 / 加载 / 空态 / 数据四态；操作列复用公共层 {@link RowActions}）。
 *
 * @param props - 组件属性
 */
function RoleRulesTable({
  rules,
  loading,
  supportsRoles,
  onEdit,
  onRequestDelete,
}: RoleRulesTableProps): ReactNode {
  const content = useIntlayer("admin-oauth-role-rules");
  const { formatDate } = useAppFormatter();
  if (supportsRoles === false) {
    return (
      <OAuthListCard loading={loading}>
        <EmptyState type="empty" fullscreen={false} description={content.notSupportedHint} />
      </OAuthListCard>
    );
  }
  const columns: Array<ListColumn<RoleRuleItem>> = [
    {
      key: "externalRole",
      header: content.colExternalRole,
      cellClassName: "font-mono text-xs",
      render: (r) => r.externalRole,
    },
    {
      key: "access",
      header: content.colAccess,
      render: (r) => (
        <Badge variant={r.access === "allowed" ? "default" : "destructive"}>
          {r.access === "allowed" ? content.accessAllowed : content.accessDenied}
        </Badge>
      ),
    },
    {
      key: "mappedRole",
      header: content.colMappedRole,
      render: (r) => r.mappedRole,
    },
    {
      key: "updatedAt",
      header: content.colUpdatedAt,
      cellClassName: "text-muted-foreground",
      render: (r) => formatDate(new Date(r.createdAt), { dateStyle: "medium", timeStyle: "short" }),
    },
    {
      key: "actions",
      header: content.colActions,
      align: "right",
      render: (r) => (
        <RowActions
          actions={[
            { key: "edit", label: content.actionEdit, onClick: () => onEdit(r), variant: "ghost" },
            {
              key: "delete",
              label: content.actionDelete,
              onClick: () => onRequestDelete(r),
              variant: "ghost",
              destructive: true,
            },
          ]}
        />
      ),
    },
  ];
  return (
    <OAuthListCard loading={loading}>
      {rules.length === 0 ? (
        <EmptyState type="empty" fullscreen={false} description={content.emptyHint} />
      ) : (
        <ListTable columns={columns} rows={rules} rowKey={(r) => r.id} />
      )}
    </OAuthListCard>
  );
}

/** 规则表单字段属性 */
interface RoleRuleFormFieldsProps {
  /** 表单状态 */
  form: RoleRuleForm;
  /** 本地角色候选（数据源 = 角色目录） */
  roleOptions: { name: string }[];
  /** 字段变更回调 */
  onFieldChange: (patch: Partial<RoleRuleForm>) => void;
}

/**
 * 规则表单字段（外部角色 / 准入策略 / 映射本地角色）。
 *
 * @param props - 组件属性
 */
function RoleRuleFormFields({
  form,
  roleOptions,
  onFieldChange,
}: RoleRuleFormFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-role-rules");
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="rule-external">{content.formExternalRole}</Label>
        <Input
          id="rule-external"
          value={form.externalRole}
          disabled={!!form.item}
          onChange={(e) => onFieldChange({ externalRole: e.target.value })}
          placeholder="role-app-normal-user"
        />
      </div>
      <LabeledSelectField
        label={content.formAccess}
        value={form.access}
        onValueChange={(v) =>
          onFieldChange({ access: asEnum(v, ["allowed", "denied"] as const, "denied") })
        }
      >
        <SelectItem value="allowed">{content.accessAllowed}</SelectItem>
        <SelectItem value="denied">{content.accessDenied}</SelectItem>
      </LabeledSelectField>
      <div className="space-y-1.5">
        <Label>{content.formMappedRole}</Label>
        <Select value={form.mappedRole} onValueChange={(v) => onFieldChange({ mappedRole: v })}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {roleOptions.map((opt) => (
              <SelectItem key={opt.name} value={opt.name}>
                {opt.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
