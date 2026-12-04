"use client";

import { useCallback, useEffect, useState } from "react";

import { Plus } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { adminCreateRole, adminDeleteRole, adminListRoles, adminUpdateRole } from "@/actions/roles";
import {
  AdminPageHeader,
  ConfirmDialog,
  ListCard,
  ListPagination,
  ListTable,
  RowActions,
  runListAction,
  type ListColumn,
} from "@/components/admin/list-layout";
import { AdminQueryErrorState } from "@/components/admin/query-error-state";
import LoadingState from "@/components/semantic/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ADMIN_ROLE_NAME } from "@/lib/auth/role-guard";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter, type UseAppFormatter } from "@/lib/i18n/use-app-formatter";
import { useUrlFilters } from "@/lib/ui/use-url-filters";

interface RoleItem {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  /** v2.2：预置角色标记 */
  isBuiltin: boolean;
  /** v2.2：启用状态（禁用 → 该角色用户禁止登录） */
  enabled: boolean;
  createdAt: string;
}

const PAGE_SIZE = 10;

/** 列表 URL 参数缺省值（键集合即白名单） */
const ROLE_LIST_DEFAULTS = { page: "1" } as const;

/** URL 页码 → 正整数（非法值回落第 1 页） */
function toRolePage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** admin-roles 字典类型 */
type RolesDictionary = ReturnType<typeof useIntlayer<"admin-roles">>;

/** 权限文本 → 权限数组（按半角/全角逗号与空白分隔，忽略空段） */
function parsePermissions(text: string): string[] {
  return text
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 新建/编辑角色表单（联动变更合并为单一对象——react-doctor prefer-useReducer） */
interface RoleForm {
  open: boolean;
  item: RoleItem | null;
  name: string;
  description: string;
  permissionsText: string;
  enabled: boolean;
}

const EMPTY_ROLE_FORM: RoleForm = {
  open: false,
  item: null,
  name: "",
  description: "",
  permissionsText: "",
  enabled: true,
};

/** 异步操作状态（loading/saving/deleting 与 error 同生命周期，合并防遗漏） */
interface RolePageStatus {
  loading: boolean;
  saving: boolean;
  deleting: boolean;
  error: string | null;
  /** 失败时的契约错误码（`FORBIDDEN` → 禁止访问空态） */
  errorCode: string | null;
}

const INITIAL_STATUS: RolePageStatus = {
  loading: true,
  saving: false,
  deleting: false,
  error: null,
  errorCode: null,
};

/** 角色行操作回调 */
interface RoleRowHandlers {
  onEdit: (role: RoleItem) => void;
  onDelete: (role: RoleItem) => void;
  onToggleEnabled: (role: RoleItem, next: boolean) => void;
}

/** 角色表格列定义参数（避免超过 4 个位置参数——qlty 参数上限） */
interface RoleColumnsOptions {
  /** admin-roles 字典 */
  content: RolesDictionary;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 行操作回调 */
  handlers: RoleRowHandlers;
}

/** 权限列单元格：预置角色只读提示，自定义角色列出权限或占位 "-" */
function renderPermissionsCell(role: RoleItem, content: RolesDictionary) {
  if (role.isBuiltin) {
    return <span className="text-muted-foreground">{content.builtinLockedHint}</span>;
  }
  return (role.permissions ?? []).join(", ") || "-";
}

/** 状态列单元格：启停开关 + 状态文案（admin 角色开关禁用） */
function renderEnabledCell(
  role: RoleItem,
  content: RolesDictionary,
  onToggleEnabled: RoleRowHandlers["onToggleEnabled"],
) {
  return (
    <div className="flex items-center gap-2">
      <Switch
        checked={role.enabled}
        disabled={role.name === ADMIN_ROLE_NAME}
        onCheckedChange={(next) => onToggleEnabled(role, next)}
        aria-label={role.enabled ? content.statusEnabled : content.statusDisabled}
      />
      <span className="text-sm text-muted-foreground">
        {role.enabled ? content.statusEnabled : content.statusDisabled}
      </span>
    </div>
  );
}

/** 操作列单元格：预置角色展示锁定提示，其余展示编辑 / 删除行内操作 */
function renderActionsCell(role: RoleItem, content: RolesDictionary, handlers: RoleRowHandlers) {
  if (role.isBuiltin) {
    return <span className="text-xs text-muted-foreground">{content.builtinLockedHint}</span>;
  }
  return (
    <RowActions
      actions={[
        { key: "edit", label: content.actionEdit, onClick: () => handlers.onEdit(role) },
        {
          key: "delete",
          label: content.actionDelete,
          destructive: true,
          onClick: () => handlers.onDelete(role),
        },
      ]}
    />
  );
}

/**
 * 角色表格列定义（6 列，表格壳复用公共层 {@link ListTable}）。
 *
 * 名称列内联"内置"徽章；权限与操作列对预置角色只读；
 * 状态列以 Switch 表达启停（admin 角色不可禁用）。
 *
 * @param options - 列定义参数
 * @returns 6 列的定义数组
 */
function buildRoleColumns({
  content,
  formatDate,
  handlers,
}: RoleColumnsOptions): Array<ListColumn<RoleItem>> {
  return [
    {
      key: "name",
      header: content.colName,
      cellClassName: "font-medium",
      render: (role) => (
        <div className="flex items-center gap-2">
          {role.name}
          {role.isBuiltin ? <Badge variant="secondary">{content.builtinBadge}</Badge> : null}
        </div>
      ),
    },
    {
      key: "description",
      header: content.colDescription,
      cellClassName: "max-w-[240px] truncate text-muted-foreground",
      render: (role) => role.description ?? "-",
    },
    {
      key: "permissions",
      header: content.colPermissions,
      cellClassName: "max-w-[240px] truncate",
      render: (role) => renderPermissionsCell(role, content),
    },
    {
      key: "status",
      header: content.colStatus,
      render: (role) => renderEnabledCell(role, content, handlers.onToggleEnabled),
    },
    {
      key: "createdAt",
      header: content.colCreatedAt,
      cellClassName: "text-muted-foreground",
      render: (role) => formatDate(new Date(role.createdAt), { dateStyle: "medium" }),
    },
    {
      key: "actions",
      header: content.colActions,
      align: "right",
      render: (role) => renderActionsCell(role, content, handlers),
    },
  ];
}

/** 角色表单保存入参（新建不带 enabled，更新才携带——与 Server Action 契约一致） */
function buildRolePayload(form: RoleForm) {
  return {
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    permissions: parsePermissions(form.permissionsText),
    ...(form.item ? { enabled: form.enabled } : {}),
  };
}

/** 新建/编辑角色 Dialog 属性 */
interface RoleDialogProps {
  form: RoleForm;
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onFieldChange: (patch: Partial<RoleForm>) => void;
  onSave: () => void;
}

/**
 * 新建/编辑角色 Dialog（仅自定义角色可达——预置角色在列表内不渲染编辑入口）。
 *
 * @param props - 组件属性
 */
function RoleFormDialog({ form, saving, onOpenChange, onFieldChange, onSave }: RoleDialogProps) {
  const content = useIntlayer("admin-roles");
  const shared = useIntlayer("admin-pages");
  const editItem = form.item;
  return (
    <Dialog open={form.open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editItem ? content.drawerEditTitle : content.drawerNewTitle}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="role-name">{content.formName}</Label>
            <Input
              id="role-name"
              value={form.name}
              onChange={(e) => onFieldChange({ name: e.target.value })}
              placeholder={content.formName}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-description">{content.formDescription}</Label>
            <Textarea
              id="role-description"
              rows={2}
              value={form.description}
              onChange={(e) => onFieldChange({ description: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="role-permissions">{content.formPermissions}</Label>
            <Input
              id="role-permissions"
              value={form.permissionsText}
              onChange={(e) => onFieldChange({ permissionsText: e.target.value })}
              placeholder={content.permissionsPlaceholder}
            />
            <p className="text-xs text-muted-foreground">{content.permissionsPlaceholder}</p>
          </div>
          {editItem ? (
            <div className="flex items-center justify-between gap-4">
              <Label>{content.colStatus}</Label>
              <Switch
                checked={form.enabled}
                onCheckedChange={(enabled) => onFieldChange({ enabled })}
                aria-label={content.colStatus}
              />
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {shared["admin-pages.cancel"]}
          </Button>
          <Button onClick={onSave} disabled={!form.name.trim() || saving}>
            {saving ? shared["admin-pages.saving"] : content.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A04 角色管理页。
 *
 * 用户故事：作为平台管理员，我需要维护角色目录——
 * - 打开页面即看到当前页角色（名称 / 描述 / 权限 / 状态 / 创建时间 / 操作）；
 * - 预置角色只读（仅可启停，admin 角色不可禁用），自定义角色可编辑 / 删除；
 * - 列表外壳、表格、分页、确认弹窗与写操作兜底统一复用 admin 列表公共层；
 * - 查询失败显示可重试错误态，不伪装成空数据。
 *
 * @returns 角色管理页 JSX
 */
export default function RoleListPage() {
  const content = useIntlayer("admin-roles");
  const shared = useIntlayer("admin-pages");
  const { formatDate } = useAppFormatter();
  const queryFailed = String(shared["admin-pages.queryFailed"]);

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [total, setTotal] = useState(0);
  const { filters, apply } = useUrlFilters("/admin/roles", ROLE_LIST_DEFAULTS);
  const page = toRolePage(filters.page);
  const setPage = useCallback((next: number) => apply({ page: String(next) }), [apply]);
  const [form, setForm] = useState<RoleForm>(EMPTY_ROLE_FORM);
  const [status, setStatus] = useState<RolePageStatus>(INITIAL_STATUS);
  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);

  /** 局部更新异步状态（保持 setStatus 单一来源） */
  const updateStatus = useCallback(
    (patch: Partial<RolePageStatus>) => setStatus((prev) => ({ ...prev, ...patch })),
    [],
  );

  /** 拉取当前页角色（服务端分页；越界页自动回退到最后一页） */
  const load = useCallback(async () => {
    updateStatus({ loading: true });
    try {
      const res = await adminListRoles({ page, pageSize: PAGE_SIZE });
      if (res.ok) {
        const data = contractInput<{ items: RoleItem[]; total: number }>(res.data);
        // 删除末页最后一条后 page 可能越界：回退到最后一页，由 effect 重新拉取
        if (data.items.length === 0 && data.total > 0 && page > 1) {
          setPage(Math.max(1, Math.ceil(data.total / PAGE_SIZE)));
          return;
        }
        setRoles(data.items);
        setTotal(data.total);
        updateStatus({ error: null, errorCode: null });
      } else {
        updateStatus({
          error: res.error?.message ?? queryFailed,
          errorCode: res.error?.code ?? null,
        });
      }
    } catch {
      // 传输 / 鉴权异常同样收敛为错误态，不伪装成空数据
      updateStatus({ error: queryFailed, errorCode: null });
    } finally {
      updateStatus({ loading: false });
    }
  }, [page, setPage, updateStatus, queryFailed]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  /** 打开新建 Dialog */
  const openCreate = () => {
    setForm({ ...EMPTY_ROLE_FORM, open: true });
  };

  /** 打开编辑 Dialog（回填表单） */
  const openEdit = (r: RoleItem) => {
    setForm({
      open: true,
      item: r,
      name: r.name,
      description: r.description ?? "",
      permissionsText: (r.permissions ?? []).join(", "),
      enabled: r.enabled,
    });
  };

  /** 新建 / 更新角色（空名称不发请求，保持弹窗打开） */
  const handleSave = async () => {
    if (!form.name.trim()) return;
    updateStatus({ saving: true });
    const editing = form.item;
    await runListAction({
      run: () =>
        editing
          ? adminUpdateRole(editing.id, buildRolePayload(form))
          : adminCreateRole(buildRolePayload(form)),
      successText: editing ? content.msgUpdated : content.msgCreated,
      failureText: content.msgSaveFailed,
      onSuccess: () => {
        setForm((prev) => ({ ...prev, open: false }));
        void load();
      },
      onSettled: () => updateStatus({ saving: false }),
    });
  };

  /** 删除角色 */
  const handleDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    updateStatus({ deleting: true });
    await runListAction({
      run: () => adminDeleteRole(target.id),
      successText: content.msgDeleted,
      failureText: content.msgDeleteFailed,
      onSuccess: () => {
        setDeleteTarget(null);
        void load();
      },
      onSettled: () => updateStatus({ deleting: false }),
    });
  };

  /** 列表内启停开关（v2.2：预置角色仅可启停；admin 服务端拒绝禁用） */
  const handleToggleEnabled = async (r: RoleItem, next: boolean) => {
    updateStatus({ saving: true });
    await runListAction({
      run: () => adminUpdateRole(r.id, { enabled: next }),
      successText: next ? content.statusEnabled : content.statusDisabled,
      failureText: content.msgSaveFailed,
      onSuccess: () => void load(),
      onSettled: () => updateStatus({ saving: false }),
    });
  };

  const columns = buildRoleColumns({
    content,
    formatDate,
    handlers: {
      onEdit: openEdit,
      onDelete: setDeleteTarget,
      onToggleEnabled: (r, next) => void handleToggleEnabled(r, next),
    },
  });
  // 分页由服务端驱动：total 来自契约端点，页面不再切片
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={content.title}
        action={
          <Button onClick={openCreate}>
            <Plus className="mr-2 size-4" aria-hidden="true" />
            {content.newRole}
          </Button>
        }
      />

      <ListCard className="space-y-4">
        {status.errorCode === "FORBIDDEN" ? (
          <AdminQueryErrorState error={status.error ?? queryFailed} code={status.errorCode} />
        ) : (
          <LoadingState
            loading={status.loading}
            error={status.error}
            isEmpty={roles.length === 0}
            onRetry={() => void load()}
            skeletonRows={5}
          >
            <ListTable columns={columns} rows={roles} rowKey={(row) => row.id} />
          </LoadingState>
        )}

        <ListPagination
          variant="numbered"
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          hidden={status.loading || status.error !== null || roles.length === 0}
        />
      </ListCard>

      <RoleFormDialog
        form={form}
        saving={status.saving}
        onOpenChange={(open) => {
          void (!open && setForm((prev) => ({ ...prev, open: false })));
        }}
        onFieldChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        onSave={() => void handleSave()}
      />

      {/* 删除角色确认（公共层单一来源；进行中保留原按钮文案） */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title={content.confirmDelete}
        confirmLabel={content.actionDelete}
        busyLabel={content.actionDelete}
        busy={status.deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
