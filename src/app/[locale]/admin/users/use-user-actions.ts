"use client";

import { useState } from "react";

import { getLocalizedUrl } from "intlayer";
import { toast } from "sonner";

import {
  adminCreateUser,
  adminDeleteUser,
  adminResetPassword,
  adminToggleUserStatus,
  adminUpdateUserName,
  adminUpdateUserRole,
} from "@/actions/users";
import { runListAction } from "@/components/admin/list-layout";
import { impersonateUserAsAdmin } from "@/lib/auth/admin-impersonation";
import { ADMIN_UI_IMPERSONATION_REDIRECT } from "@/lib/auth/admin-plugin";
import { contractInput } from "@/lib/contract/input";

import { type BanSubmitInput } from "./[id]/ban-user-dialog";
import type { CreateModalState, EditModalState, ResetModalState, RoleOption } from "./user-dialogs";
import type { UsersDictionary, UserItem, UserRowHandlers } from "./user-table";

/** 角色弹窗初值：角色目录内的角色原样（含自定义/禁用），目录外折叠为 normal-user（OCR-H3） */
function toDialogRole(role: string, roleNames: Set<string>): string {
  if (roleNames.has(role)) return role;
  return "normal-user";
}

/** 新建用户弹窗初始态（每次打开/关闭都回到空草稿） */
const EMPTY_CREATE_MODAL: CreateModalState = {
  open: false,
  email: "",
  name: "",
  role: "normal-user",
  generatedPassword: null,
};

/** 编辑用户弹窗初始态 */
const EMPTY_EDIT_MODAL: EditModalState = {
  open: false,
  userId: "",
  name: "",
  role: "normal-user",
  originalName: "",
  originalRole: "normal-user",
};

/** 重置密码弹窗初始态 */
const EMPTY_RESET_MODAL: ResetModalState = {
  open: false,
  userId: "",
  userName: "",
  generatedPassword: null,
};

/** 列表页所在路由的最小结构（next/navigation 的 AppRouter 子集） */
interface UserActionsRouter {
  push: (url: string) => void;
  replace: (url: string) => void;
  refresh: () => void;
}

interface UseUserRowActionsOptions {
  load: () => Promise<void> | void;
  router: UserActionsRouter;
  locale: string;
  roleOptions: RoleOption[];
  content: UsersDictionary;
}

/**
 * 用户列表页的行级写动作与弹窗状态（新建 / 编辑 / 重置密码 / 启用禁用 / 删除 / 伪装登录）。
 *
 * 用户故事：作为平台管理员，我需要在列表里直接维护用户，且每个危险动作都有
 * 二次确认、失败可见提示、成功后刷新列表——全部经 `runListAction` 统一兜底。
 *
 * @param options - 列表加载函数、路由、语言、角色候选与字典
 * @returns 弹窗状态、打开/关闭/字段变更入口、提交处理器与行操作回调
 */
// oxlint-disable-next-line max-lines-per-function -- 行级动作 hook：六个弹窗状态 + 提交处理器 + 行回调共享同一组 load/router，拆分会重复穿透 props
export function useUserRowActions({
  load,
  router,
  locale,
  roleOptions,
  content,
}: UseUserRowActionsOptions) {
  const [createModal, setCreateModal] = useState<CreateModalState>(EMPTY_CREATE_MODAL);
  const [creating, setCreating] = useState(false);
  const [editModal, setEditModal] = useState<EditModalState>(EMPTY_EDIT_MODAL);
  const [editSaving, setEditSaving] = useState(false);
  const [resetModal, setResetModal] = useState<ResetModalState>(EMPTY_RESET_MODAL);
  const [resetLoading, setResetLoading] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<UserItem | null>(null);
  const [toggling, setToggling] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [impersonateTarget, setImpersonateTarget] = useState<UserItem | null>(null);
  const [impersonating, setImpersonating] = useState(false);

  /** 保存编辑（姓名 trim 1~80；只提交实际变更的字段） */
  const handleSaveUser = async () => {
    const trimmedName = editModal.name.trim();
    if (!trimmedName) {
      toast.error(content.nameRequired);
      return;
    }
    setEditSaving(true);
    await runListAction({
      run: async () => {
        if (trimmedName !== editModal.originalName) {
          const nameRes = await adminUpdateUserName({
            userId: editModal.userId,
            displayName: trimmedName,
          });
          if (!nameRes.ok) return nameRes;
        }
        if (editModal.role !== editModal.originalRole) {
          return adminUpdateUserRole({ userId: editModal.userId, role: editModal.role });
        }
        return { ok: true };
      },
      successText: content.msgUserUpdated,
      failureText: content.msgUpdateFailed,
      onSuccess: () => {
        setEditModal(EMPTY_EDIT_MODAL);
        void load();
      },
      onSettled: () => setEditSaving(false),
    });
  };

  /** 重置密码（SEC-2）：服务端生成一次性密码，明文仅展示一次 */
  const handleResetPassword = async () => {
    setResetLoading(true);
    let generated: string | null = null;
    await runListAction({
      run: async () => {
        const res = await adminResetPassword({ userId: resetModal.userId });
        if (!res.ok || !res.data) return res;
        // Action 返回联合类型，此处仅取一次性密码字段
        const data = contractInput<{ password: string }>(res.data);
        generated = data.password;
        return res;
      },
      successText: content.msgPasswordReset,
      failureText: content.msgResetFailed,
      onSuccess: () => setResetModal((s) => ({ ...s, generatedPassword: generated })),
      onSettled: () => setResetLoading(false),
    });
  };

  /** 复制一次性密码到剪贴板（重置密码弹窗） */
  const handleCopyPassword = async () => {
    if (!resetModal.generatedPassword) return;
    try {
      await navigator.clipboard.writeText(resetModal.generatedPassword);
      toast.success(content.copied);
    } catch {
      toast.error(content.copyFailed);
    }
  };

  /** A-49：代建号（服务端生成一次性密码；成功后在弹窗内展示一次并刷新列表） */
  const handleCreateUser = async () => {
    setCreating(true);
    let generated: string | null = null;
    await runListAction({
      run: async () => {
        const res = await adminCreateUser({
          email: createModal.email.trim(),
          name: createModal.name.trim(),
          role: createModal.role,
        });
        if (!res.ok || !res.data) return res;
        // Action 返回联合类型，此处仅取一次性密码字段
        const data = contractInput<{ password: string }>(res.data);
        generated = data.password;
        return res;
      },
      successText: content.msgUserCreated,
      failureText: content.msgCreateFailed,
      onSuccess: () => {
        setCreateModal((s) => ({ ...s, generatedPassword: generated }));
        void load();
      },
      onSettled: () => setCreating(false),
    });
  };

  /** 复制代建号一次性密码 */
  const handleCopyCreatePassword = async () => {
    if (!createModal.generatedPassword) return;
    try {
      await navigator.clipboard.writeText(createModal.generatedPassword);
      toast.success(content.copied);
    } catch {
      toast.error(content.copyFailed);
    }
  };

  /**
   * 封禁用户（列表页禁用操作）：原因 + 可选时长（秒）经封禁弹窗收集后提交。
   *
   * @param input - 弹窗回填的封禁原因与时长
   */
  const handleBanUser = async (input: BanSubmitInput) => {
    const target = toggleTarget;
    if (!target) return;
    setToggling(true);
    await runListAction({
      run: () =>
        adminToggleUserStatus({
          userId: target.id,
          disabled: true,
          banReason: input.banReason,
          ...(input.banExpiresIn === undefined ? {} : { banExpiresIn: input.banExpiresIn }),
        }),
      successText: content.msgDisabled,
      failureText: content.msgOpFailed,
      onSuccess: () => {
        setToggleTarget(null);
        void load();
      },
      onSettled: () => setToggling(false),
    });
  };

  /** 启用用户（列表页启用操作）：二次确认后提交，成功关闭弹窗并刷新列表 */
  const handleEnableUser = async () => {
    const target = toggleTarget;
    if (!target) return;
    setToggling(true);
    await runListAction({
      run: () => adminToggleUserStatus({ userId: target.id, disabled: false }),
      successText: content.msgEnabled,
      failureText: content.msgOpFailed,
      onSuccess: () => {
        setToggleTarget(null);
        void load();
      },
      onSettled: () => setToggling(false),
    });
  };

  /** A02：删除用户（软删除 + 匿名化；成功后刷新列表） */
  const handleDeleteUser = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleting(true);
    await runListAction({
      run: () => adminDeleteUser(target.id),
      successText: content.msgUserDeleted,
      failureText: content.msgOpFailed,
      onSuccess: () => {
        setDeleteTarget(null);
        void load();
      },
      onSettled: () => setDeleting(false),
    });
  };

  /** A02：以该用户身份进入（复用共享 impersonation 入口；成功后回控制台） */
  const handleImpersonate = async () => {
    const target = impersonateTarget;
    if (!target) return;
    setImpersonating(true);
    await runListAction({
      run: async () => {
        const result = await impersonateUserAsAdmin(target.id);
        return result.ok ? { ok: true } : { ok: false, error: { message: result.message } };
      },
      successText: content.impersonateEntering,
      failureText: content.msgImpersonateFailed,
      onSuccess: () => {
        router.replace(getLocalizedUrl(ADMIN_UI_IMPERSONATION_REDIRECT, locale));
        router.refresh();
      },
      onSettled: () => setImpersonating(false),
    });
  };

  // 行操作回调（列定义与对话框句柄的统一入口）
  const roleNames = new Set(roleOptions.map((option) => option.name));
  const rowHandlers: UserRowHandlers = {
    openDetail: (id) => router.push(getLocalizedUrl(`/admin/users/${id}`, locale)),
    openEdit: (user) => {
      const role = toDialogRole(user.role, roleNames);
      setEditModal({
        open: true,
        userId: user.id,
        name: user.name,
        role,
        originalName: user.name,
        originalRole: role,
      });
    },
    openResetModal: (user) =>
      setResetModal({ open: true, userId: user.id, userName: user.name, generatedPassword: null }),
    openToggle: (user) => setToggleTarget(user),
    openImpersonate: (user) => setImpersonateTarget(user),
    openDelete: (user) => setDeleteTarget(user),
  };

  return {
    createModal,
    creating,
    openCreateModal: () => setCreateModal({ ...EMPTY_CREATE_MODAL, open: true }),
    closeCreateModal: () => setCreateModal(EMPTY_CREATE_MODAL),
    patchCreateModal: (patch: Partial<CreateModalState>) =>
      setCreateModal((s) => ({ ...s, ...patch })),
    handleCreateUser,
    handleCopyCreatePassword,

    editModal,
    editSaving,
    closeEditModal: () => setEditModal(EMPTY_EDIT_MODAL),
    patchEditModal: (patch: Partial<EditModalState>) => setEditModal((s) => ({ ...s, ...patch })),
    handleSaveUser,

    resetModal,
    resetLoading,
    closeResetModal: () => setResetModal((s) => ({ ...s, open: false, generatedPassword: null })),
    handleResetPassword,
    handleCopyPassword,

    toggleTarget,
    toggling,
    closeToggle: () => setToggleTarget(null),
    handleBanUser,
    handleEnableUser,

    deleteTarget,
    deleting,
    closeDelete: () => setDeleteTarget(null),
    handleDeleteUser,

    impersonateTarget,
    impersonating,
    closeImpersonate: () => setImpersonateTarget(null),
    handleImpersonate,

    rowHandlers,
  };
}
