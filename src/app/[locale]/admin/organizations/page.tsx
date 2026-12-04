"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Plus } from "lucide-react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminCreateOrganization,
  adminDeleteOrganization,
  adminListOrganizationInvitations,
  adminListOrganizationMembers,
  adminListOrganizations,
  adminUpdateOrganization,
  type OrganizationInvitationItem,
  type OrganizationMemberItem,
} from "@/actions/organizations";
import { ConfirmDialog } from "@/components/admin/list-layout";
import LoadingState from "@/components/semantic/LoadingState";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { OrganizationFormDialog, type OrgFormValues } from "./organization-form-dialog";
import { OrganizationMembersDialog } from "./organization-members-dialog";
import { buildOrgTree, flattenOrgTree, type AdminOrgItem } from "./organization-tree";

/** 组织列表行（Server Action 返回形态）。 */
type OrgItem = AdminOrgItem;

/** 新建/编辑表单状态：对话框开关与编辑目标 + 表单值。 */
interface OrgForm extends OrgFormValues {
  /** 是否打开 */
  open: boolean;
  /** 编辑目标（null 表示新建） */
  item: AdminOrgItem | null;
}

const EMPTY_ORG_FORM: OrgForm = {
  open: false,
  item: null,
  name: "",
  description: "",
  parentId: "",
  initialAdminEmail: "",
};

/** 异步操作状态（loading/saving/deleting 与 error 同生命周期，合并防遗漏） */
interface OrgPageStatus {
  loading: boolean;
  saving: boolean;
  deleting: boolean;
  error: string | null;
  /** 权限不足（FORBIDDEN）：渲染禁止访问空态而非可重试错误 */
  errorCode: string | null;
}

const INITIAL_ORG_STATUS: OrgPageStatus = {
  loading: true,
  saving: false,
  deleting: false,
  error: null,
  errorCode: null,
};

export default function OrganizationPage() {
  const content = useIntlayer("admin-organizations");
  const shared = useIntlayer("admin-pages");
  const { formatDate } = useAppFormatter();

  const [allOrgs, setAllOrgs] = useState<OrgItem[]>([]);
  const [form, setForm] = useState<OrgForm>(EMPTY_ORG_FORM);
  const [status, setStatus] = useState<OrgPageStatus>(INITIAL_ORG_STATUS);
  const [deleteTarget, setDeleteTarget] = useState<OrgItem | null>(null);
  /** 成员/邀请面板目标组织（A-19/A-31：管理端组织详情） */
  const [membersTarget, setMembersTarget] = useState<OrgItem | null>(null);
  /** 面板数据：在「成员」按钮点击事件里取数下发（面板本体无 effect、无数据访问） */
  const [panel, setPanel] = useState<{
    orgId: string;
    members: OrganizationMemberItem[];
    invitations: OrganizationInvitationItem[];
  } | null>(null);
  const [panelLoading, setPanelLoading] = useState(false);

  /** 取成员与邀请（写成功后由面板回调再次调用，保持单一数据源） */
  const loadPanel = useCallback(
    async (target: OrgItem) => {
      setPanelLoading(true);
      try {
        const [memberResult, invitationResult] = await Promise.all([
          adminListOrganizationMembers(target.id),
          adminListOrganizationInvitations(target.id),
        ]);
        if (memberResult.ok && invitationResult.ok) {
          setPanel({
            orgId: target.id,
            members: memberResult.data ?? [],
            invitations: invitationResult.data ?? [],
          });
        } else {
          toast.error(
            memberResult.error?.message ??
              invitationResult.error?.message ??
              content.msgMembersFailed,
          );
          setPanel(null);
        }
      } catch {
        toast.error(content.msgMembersFailed);
        setPanel(null);
      } finally {
        setPanelLoading(false);
      }
    },
    [content.msgMembersFailed],
  );

  /** 打开面板：先置为加载态，再在事件里取数（不在组件 effect 内发起） */
  const openMembers = (target: OrgItem) => {
    setMembersTarget(target);
    setPanel(null);
    void loadPanel(target);
  };

  /** 面板写成功后的回读（沿用当前目标组织） */
  const refreshPanel = () => {
    if (membersTarget) void loadPanel(membersTarget);
  };

  const queryFailed = shared["admin-pages.queryFailed"];

  /** 局部更新异步状态（保持 setStatus 单一来源） */
  const updateStatus = useCallback(
    (patch: Partial<OrgPageStatus>) => setStatus((prev) => ({ ...prev, ...patch })),
    [],
  );

  /** 局部更新表单字段（保持 setForm 单一来源） */
  const updateForm = useCallback(
    (patch: Partial<OrgForm>) => setForm((prev) => ({ ...prev, ...patch })),
    [],
  );

  /** 加载组织列表 */
  const load = useCallback(async () => {
    updateStatus({ loading: true, error: null, errorCode: null });
    try {
      const res = await adminListOrganizations();
      if (res.ok) {
        setAllOrgs(contractInput<OrgItem[] | null>(res.data) ?? []);
      } else {
        updateStatus({
          error: res.error?.message ?? queryFailed,
          errorCode: res.error?.code ?? null,
        });
      }
    } catch {
      updateStatus({ error: queryFailed });
    } finally {
      updateStatus({ loading: false });
    }
  }, [queryFailed, updateStatus]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  /** 父级下拉选项（编辑时排除自身及其子树） */
  const parentOptions = useMemo(
    () => flattenOrgTree(buildOrgTree(allOrgs, form.item?.id)),
    [allOrgs, form.item],
  );

  /** 打开新建对话框 */
  const openCreate = () => {
    setForm({ ...EMPTY_ORG_FORM, open: true });
  };

  /** 打开编辑对话框 */
  const openEdit = (item: OrgItem) => {
    setForm({
      open: true,
      item,
      name: item.name,
      description: item.description ?? "",
      parentId: item.parentId ?? "",
      initialAdminEmail: "",
    });
  };

  /** 保存（新建/编辑） */
  const handleSave = async () => {
    const trimmed = form.name.trim();
    if (!trimmed) {
      toast.error(shared["admin-pages.orgNameRequired"]);
      return;
    }
    updateStatus({ saving: true });
    try {
      const name = trimmed;
      const description = form.description.trim() || undefined;
      const parentId = form.parentId === "" ? null : form.parentId;
      const res = form.item
        ? await adminUpdateOrganization(form.item.id, { name, description, parentId })
        : await adminCreateOrganization({
            name,
            description,
            parentId: parentId ?? undefined,
            // 官方 createOrganization 以操作者为 owner；此处仅追加可选初始管理员
            initialAdminEmail: form.initialAdminEmail.trim() || undefined,
          });
      if (res.ok) {
        toast.success(form.item ? content.msgUpdated : content.msgCreated);
        setForm((prev) => ({ ...prev, open: false }));
        void load();
      } else {
        toast.error(res.error?.message ?? content.msgSaveFailed);
      }
    } catch {
      toast.error(content.msgSaveFailed);
    } finally {
      updateStatus({ saving: false });
    }
  };

  /** 删除组织 */
  const handleDelete = async () => {
    if (!deleteTarget) return;
    updateStatus({ deleting: true });
    try {
      const res = await adminDeleteOrganization(deleteTarget.id);
      if (res.ok) {
        toast.success(content.msgDeleted);
        setDeleteTarget(null);
        void load();
      } else {
        toast.error(res.error?.message ?? content.msgDeleteFailed);
      }
    } catch {
      toast.error(content.msgDeleteFailed);
    } finally {
      updateStatus({ deleting: false });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{content.title}</h1>
        </div>
        <Button onClick={openCreate}>
          <Plus className="mr-2 size-4" aria-hidden="true" />
          {content.newOrg}
        </Button>
      </div>

      <Card>
        <CardContent className="pt-6">
          {status.loading || status.error !== null || allOrgs.length === 0 ? (
            <LoadingState
              loading={status.loading}
              error={status.error}
              errorType={status.errorCode === "FORBIDDEN" ? "forbidden" : "error"}
              isEmpty={allOrgs.length === 0}
              onRetry={load}
              skeletonRows={5}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{content.colName}</TableHead>
                  <TableHead>{content.colDescription}</TableHead>
                  <TableHead>{content.colParent}</TableHead>
                  <TableHead>{content.colMemberCount}</TableHead>
                  <TableHead>{content.colCreatedAt}</TableHead>
                  <TableHead className="text-right">{content.colActions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {allOrgs.map((org) => (
                  <TableRow key={org.id}>
                    <TableCell className="font-medium">{org.name}</TableCell>
                    <TableCell className="max-w-52 truncate text-sm text-muted-foreground">
                      {org.description ?? "-"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {allOrgs.find((o) => o.id === org.parentId)?.name ?? "-"}
                    </TableCell>
                    <TableCell className="text-sm">{org.memberCount}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatDate(new Date(org.createdAt), { dateStyle: "medium" })}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openMembers(org)}>
                          {content.actionMembers}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => openEdit(org)}>
                          {content.actionEdit}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(org)}
                        >
                          {content.actionDelete}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 新建/编辑 Dialog */}
      <OrganizationFormDialog
        open={form.open}
        item={form.item}
        values={form}
        parentOptions={parentOptions}
        saving={status.saving}
        onChange={updateForm}
        onOpenChange={(open) => updateForm({ open })}
        onSave={() => void handleSave()}
      />

      {/* 成员 / 邀请面板（A-19 A-31：管理端组织详情，全部经官方 organization 端点） */}
      <OrganizationMembersDialog
        open={membersTarget !== null}
        organization={membersTarget ? { id: membersTarget.id, name: membersTarget.name } : null}
        data={panel}
        loading={panelLoading}
        onChanged={refreshPanel}
        onOpenChange={(open) => {
          if (!open) setMembersTarget(null);
        }}
      />

      {/* 删除确认（统一 ConfirmDialog：busy 期间阻断关闭，失败保留弹窗） */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title={content.confirmDelete}
        description={deleteTarget?.name ?? ""}
        confirmLabel={content.actionDelete}
        busy={status.deleting}
        busyLabel={shared["admin-pages.deleting"]}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
