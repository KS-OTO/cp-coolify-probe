"use client";

import { Suspense, useEffect, useRef, useState } from "react";

import { toast } from "sonner";

import { adminBatchDelete, adminBatchRole, adminBatchSetStatus } from "@/actions/users";
import {
  AdminPageHeader,
  ConfirmDialog,
  ListCard,
  ListPagination,
  ListTable,
  ListToolbar,
  runListAction,
} from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Button } from "@/components/ui/button";

import { BanUserDialog } from "./[id]/ban-user-dialog";
import {
  BATCH_LIMIT,
  BatchBar,
  BatchEditDialog,
  type BatchDialogKind,
  type BatchStatusValue,
} from "./batch-bar";
import { PAGE_SIZE } from "./list-filters";
import { useUserRowActions } from "./use-user-actions";
import { useUsersList } from "./use-users-list";
import { CreateUserDialog, EditUserDialog, ResetPasswordDialog } from "./user-dialogs";
import { UserFilterSelects } from "./user-filters";
import { buildUserColumns } from "./user-table";

/** 批量弹窗（状态 / 角色 / 删除） */
type BatchKind = BatchDialogKind | "delete";

/**
 * 用户列表页主体（admin-users）。
 *
 * 用户故事：作为平台管理员，我需要检索并维护系统用户——
 * - 打开页面即看到当前页用户（用户名 / 邮箱 / 角色 / 状态 / 最近登录方式 / 创建时间 / 操作）；
 * - 搜索与角色 / 登录方式 / 状态 / 手机号筛选双向同步 URL，变更回到第 1 页；
 * - 行内可查看详情、编辑（姓名 + 角色）、重置密码、启用 / 禁用、以该用户身份进入、删除；
 * - 勾选多行后可批量改状态 / 改角色 / 删除（单批上限 50，危险动作二次确认）；
 * - 列表外壳、工具栏、表格、分页、确认弹窗与写操作兜底统一复用 admin 列表公共层。
 *
 * @returns 用户列表页 JSX
 */
export function UserListPage() {
  const {
    users,
    total,
    loading,
    error,
    forbidden,
    filters,
    roleOptions,
    loginMethodOptions,
    applyFilters,
    setSearchDraft,
    handleSearchSubmit,
    handleResetFilters,
    handleExportCsv,
    handlePageChange,
    load,
    content,
    shared,
    formatDate,
    router,
    locale,
  } = useUsersList();
  const { page, search, searchDraft } = filters;

  const {
    createModal,
    creating,
    openCreateModal,
    closeCreateModal,
    patchCreateModal,
    handleCreateUser,
    handleCopyCreatePassword,
    editModal,
    editSaving,
    closeEditModal,
    patchEditModal,
    handleSaveUser,
    resetModal,
    resetLoading,
    closeResetModal,
    handleResetPassword,
    handleCopyPassword,
    toggleTarget,
    toggling,
    closeToggle,
    handleBanUser,
    handleEnableUser,
    deleteTarget,
    deleting,
    closeDelete,
    handleDeleteUser,
    impersonateTarget,
    impersonating,
    closeImpersonate,
    handleImpersonate,
    rowHandlers,
  } = useUserRowActions({ load, router, locale, roleOptions, content });

  // A02：多选（Set 存 ID；翻页 / 筛选变更清空并提示）
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectedRef = useRef(selectedIds);
  useEffect(() => {
    selectedRef.current = selectedIds;
  }, [selectedIds]);
  const [batchKind, setBatchKind] = useState<BatchKind | null>(null);
  const [batchStatus, setBatchStatus] = useState<BatchStatusValue>("enable");
  const [batchRole, setBatchRole] = useState("normal-user");
  const [batchBusy, setBatchBusy] = useState(false);

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? new Set(users.map((user) => user.id)) : new Set());
  };
  const allSelected = users.length > 0 && users.every((user) => selectedIds.has(user.id));

  // 翻页 / 筛选变更 → 清空选择并提示（避免跨页批量作用到看不见的行）。
  // 用拼串签名做依赖：任一筛选/页码变化即触发，effect 内只读签名（无多余依赖）。
  const filterSignature = [
    page,
    search,
    filters.role,
    filters.loginMethod,
    filters.status,
    filters.kind,
    filters.devices,
    filters.policy,
    filters.consent,
    filters.createdFrom,
    filters.createdTo,
    filters.phoneBound,
    filters.phoneVerified,
  ].join("|");
  const lastFilterSignatureRef = useRef(filterSignature);
  const selectionClearedText = String(content.pageSelectionCleared);
  useEffect(() => {
    if (lastFilterSignatureRef.current === filterSignature) return;
    lastFilterSignatureRef.current = filterSignature;
    if (selectedRef.current.size === 0) return;
    setSelectedIds(new Set());
    toast.info(selectionClearedText);
  }, [filterSignature, selectionClearedText]);

  /** 批量前置校验：无选中 / 超上限（与后端 ids max(50) 对齐）直接拒绝 */
  const ensureBatchSelection = (): boolean => {
    if (selectedIds.size === 0) return false;
    if (selectedIds.size > BATCH_LIMIT) {
      toast.error(content.batchLimitExceeded);
      return false;
    }
    return true;
  };

  const openBatch = (kind: BatchKind) => {
    if (!ensureBatchSelection()) return;
    setBatchKind(kind);
  };

  /** A02：提交批量动作（状态 / 角色 / 删除），成功后清空选择并刷新 */
  const handleBatchConfirm = async () => {
    const kind = batchKind;
    if (!kind) return;
    if (!ensureBatchSelection()) {
      setBatchKind(null);
      return;
    }
    const ids = Array.from(selectedIds);
    setBatchBusy(true);
    await runListAction({
      run: () =>
        kind === "status"
          ? adminBatchSetStatus({ ids, disabled: batchStatus === "disable" })
          : kind === "role"
            ? adminBatchRole({ ids, role: batchRole })
            : adminBatchDelete({ ids }),
      successText: content.msgBatchDone.replace("{count}", String(ids.length)),
      failureText: content.msgOpFailed,
      onSuccess: () => {
        setBatchKind(null);
        setSelectedIds(new Set());
        void load();
      },
      onSettled: () => setBatchBusy(false),
    });
  };

  const columns = buildUserColumns(content, formatDate, rowHandlers, {
    selectedIds,
    allSelected,
    toggleRow,
    toggleAll,
  });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={content.title}
        action={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={handleExportCsv}>
              {content.exportCsv}
            </Button>
            <Button onClick={openCreateModal}>{content.actionCreateUser}</Button>
          </div>
        }
      />

      <ListCard className="space-y-4">
        <ListToolbar
          searchValue={searchDraft}
          searchPlaceholder={`${content.colName} / ${content.colEmail} / ${content.colPhone}`}
          onSearchChange={setSearchDraft}
          onSubmitSearch={handleSearchSubmit}
          onReset={handleResetFilters}
        >
          <UserFilterSelects
            filters={filters}
            onFilterChange={applyFilters}
            roleOptions={roleOptions}
            loginMethodOptions={loginMethodOptions}
          />
        </ListToolbar>

        {selectedIds.size > 0 ? (
          <BatchBar
            count={selectedIds.size}
            onStatus={() => openBatch("status")}
            onRole={() => openBatch("role")}
            onDelete={() => openBatch("delete")}
            onClear={() => setSelectedIds(new Set())}
          />
        ) : null}

        <LoadingState
          loading={loading}
          error={error}
          errorType={forbidden ? "forbidden" : "error"}
          isEmpty={users.length === 0 && search === ""}
          onRetry={() => void load()}
          skeletonRows={5}
        >
          {users.length === 0 ? (
            <EmptyState type="no-result" fullscreen={false} />
          ) : (
            <ListTable columns={columns} rows={users} rowKey={(row) => row.id} />
          )}
        </LoadingState>

        <ListPagination
          variant="numbered"
          page={page}
          totalPages={totalPages}
          onPageChange={handlePageChange}
          hidden={loading || users.length === 0}
        />
      </ListCard>

      {/* 编辑用户 Dialog（A02：姓名 + 角色） */}
      <EditUserDialog
        editModal={editModal}
        roleOptions={roleOptions}
        saving={editSaving}
        onOpenChange={(open) => {
          void (!open && closeEditModal());
        }}
        onFieldChange={patchEditModal}
        onSave={() => void handleSaveUser()}
      />

      {/* 重置密码 Dialog（SEC-2：服务端生成一次性密码，无明文输入/入参） */}
      <ResetPasswordDialog
        resetModal={resetModal}
        loading={resetLoading}
        onOpenChange={(open) => {
          void (!open && closeResetModal());
        }}
        onReset={() => void handleResetPassword()}
        onCopy={() => void handleCopyPassword()}
      />

      {/* 新建用户 Dialog（A-49：服务端生成一次性密码 + 首登强制改密） */}
      <CreateUserDialog
        createModal={createModal}
        roleOptions={roleOptions}
        creating={creating}
        onOpenChange={(open) => {
          void (!open && closeCreateModal());
        }}
        onFieldChange={patchCreateModal}
        onCreate={() => void handleCreateUser()}
        onCopy={() => void handleCopyCreatePassword()}
      />

      {/*
        封禁弹窗（与用户详情页共用 BanUserDialog：原因 + 时长）。
        key 按目标重建：每次打开恢复默认原因/时长草稿（避免 effect 内 setState）。
      */}
      <BanUserDialog
        key={
          toggleTarget !== null && !toggleTarget.banned ? `ban-${toggleTarget.id}` : "ban-closed"
        }
        open={toggleTarget !== null && !toggleTarget.banned}
        busy={toggling}
        onOpenChange={(open) => {
          void (!open && closeToggle());
        }}
        onSubmit={(input) => void handleBanUser(input)}
      />

      {/* 启用确认 AlertDialog（启用无附加入参，保持二次确认） */}
      <ConfirmDialog
        open={toggleTarget !== null && toggleTarget.banned}
        title={content.confirmEnable}
        description={toggleTarget?.name ?? ""}
        confirmLabel={content.actionEnable}
        busyLabel={content.actionEnable}
        busy={toggling}
        destructive={false}
        onCancel={closeToggle}
        onConfirm={() => void handleEnableUser()}
      />

      {/* A02：删除用户（危险色二次确认） */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title={content.actionDeleteUser}
        description={`${deleteTarget?.name ?? ""} — ${content.confirmDeleteDesc}`}
        confirmLabel={content.actionDeleteUser}
        busyLabel={shared["admin-pages.deleting"]}
        busy={deleting}
        destructive
        onCancel={closeDelete}
        onConfirm={() => void handleDeleteUser()}
      />

      {/* A02：以该用户身份进入（高敏动作二次确认） */}
      <ConfirmDialog
        open={impersonateTarget !== null}
        title={content.actionImpersonate}
        description={`${impersonateTarget?.name ?? ""} — ${content.impersonateDesc}`}
        confirmLabel={content.actionImpersonate}
        busyLabel={content.impersonateEntering}
        busy={impersonating}
        destructive
        onCancel={closeImpersonate}
        onConfirm={() => void handleImpersonate()}
      />

      {/* A02：批量改状态 / 改角色 */}
      <BatchEditDialog
        kind={batchKind === "status" || batchKind === "role" ? batchKind : null}
        count={selectedIds.size}
        status={batchStatus}
        role={batchRole}
        roleOptions={roleOptions}
        busy={batchBusy}
        onStatusChange={setBatchStatus}
        onRoleChange={setBatchRole}
        onCancel={() => setBatchKind(null)}
        onConfirm={() => void handleBatchConfirm()}
      />

      {/* A02：批量删除（危险色二次确认） */}
      <ConfirmDialog
        open={batchKind === "delete"}
        title={content.batchDelete}
        description={content.batchDeleteDesc.replace("{count}", String(selectedIds.size))}
        confirmLabel={content.batchConfirm}
        busyLabel={shared["admin-pages.deleting"]}
        busy={batchBusy}
        destructive
        onCancel={() => setBatchKind(null)}
        onConfirm={() => void handleBatchConfirm()}
      />
    </div>
  );
}

/**
 * 页面默认导出（useSearchParams 需要 Suspense 边界——react-doctor
 * useSearchParams-without-suspense；静态预渲染时避免整页 CSR bailout）
 *
 * @returns 带 Suspense 边界的用户列表页
 */
export default function UsersPage() {
  return (
    <Suspense fallback={null}>
      <UserListPage />
    </Suspense>
  );
}
