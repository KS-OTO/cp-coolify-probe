"use client";

/**
 * OAuth 提供方页 / 角色规则页公共层（issue #37 去重复）。
 *
 * 两页此前各自复制了同一套交互骨架，本层收敛为四处单一来源：
 * - {@link useStatusPatch}：异步状态收敛（loading / saving / syncing 同生命周期）；
 * - {@link useLoadOnce}：挂载即取数的 effect（含 setLoading 同步前缀的 oxlint 豁免）；
 * - {@link OAuthListCard}：列表卡片加载态外壳（错误 / 空态 / 表格由调用方渲染）；
 * - {@link useDeleteConfirm}：删除二次确认交互（目标选中 → 进行中 → 执行 → 刷新）。
 *
 * 表头、字段与按钮文案一律由调用方注入（两页字典命名空间不同：admin-oauth-providers /
 * admin-oauth-role-rules）；本层只读 `admin-pages` 字典的通用文案。
 */

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "cn";
import { useIntlayer } from "next-intlayer";

import {
  ConfirmDialog,
  ListCard,
  runListAction,
  type ListActionResult,
} from "@/components/admin/list-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * 异步状态收敛：返回当前状态与局部更新函数（保持 setState 单一来源）。
 *
 * @param initial - 初始状态
 * @returns `[status, updateStatus]`；`updateStatus` 引用稳定（可在 effect 依赖中使用）
 */
export function useStatusPatch<T extends object>(initial: T): [T, (patch: Partial<T>) => void] {
  const [status, setStatus] = useState<T>(initial);
  const updateStatus = useCallback(
    (patch: Partial<T>) => setStatus((prev) => ({ ...prev, ...patch })),
    [],
  );
  return [status, updateStatus];
}

/**
 * 挂载（或 load 引用变化）时执行一次数据加载。
 *
 * 数据获取的 `setLoading(true)` 同步前缀属标准 UI 状态，是 effect 的合法用途。
 *
 * @param load - 列表加载函数（引用需稳定，如 useCallback 包裹）
 */
export function useLoadOnce(load: () => void | Promise<void>): void {
  useEffect(() => {
    // oxlint-disable-next-line
    void load();
  }, [load]);
}

/** 列表卡片属性：加载态 + 其余状态内容。 */
export interface OAuthListCardProps {
  /** 是否加载中（true 时只渲染加载文案） */
  loading: boolean;
  /** 非加载态内容（错误重试 / 空态 / 表格） */
  children: ReactNode;
}

/**
 * 列表卡片：加载态渲染统一文案，其余状态交由调用方渲染。
 *
 * @param props - 组件属性
 */
export function OAuthListCard({ loading, children }: OAuthListCardProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  if (loading) {
    return (
      <ListCard>
        <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
          {shared["admin-pages.loading"]}
        </div>
      </ListCard>
    );
  }
  return <ListCard>{children}</ListCard>;
}

/** 表单对话框外壳属性。 */
export interface FormDialogShellProps {
  /** 是否打开 */
  open: boolean;
  /** 标题（新建 / 编辑） */
  title: ReactNode;
  /** 保存按钮文案 */
  saveLabel: ReactNode;
  /** 保存进行中（按钮禁用并显示通用「保存中…」） */
  saving: boolean;
  /** DialogContent 附加类名（宽度等） */
  className?: string;
  /** 打开状态变更 */
  onOpenChange: (open: boolean) => void;
  /** 保存回调 */
  onSave: () => void;
  /** 字段区 */
  children: ReactNode;
}

/**
 * 表单对话框外壳：标题 + 字段区 + 底部取消 / 保存。
 *
 * @param props - 组件属性
 */
export function FormDialogShell({
  open,
  title,
  saveLabel,
  saving,
  className,
  onOpenChange,
  onSave,
  children,
}: FormDialogShellProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* 长表单（多 URL 字段）：限制视口高度并整体滚动，避免小屏被裁切 */}
      <DialogContent className={cn("max-h-[calc(100dvh-2rem)] overflow-y-auto", className)}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {shared["admin-pages.cancel"]}
          </Button>
          <Button onClick={onSave} disabled={saving}>
            {saving ? shared["admin-pages.saving"] : saveLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 删除确认交互参数。 */
export interface DeleteConfirmOptions<T> {
  /** 执行删除（Server Action 调用） */
  remove: (target: T) => Promise<ListActionResult>;
  /** 确认弹窗标题 */
  title: ReactNode;
  /** 确认按钮文案 */
  confirmLabel: ReactNode;
  /** 目标展示名（确认弹窗描述） */
  targetName: (target: T) => string;
  /** 成功提示文案 */
  successText: string;
  /** 失败兜底文案（服务端未给 message 时使用） */
  failureText: string;
  /** 成功后刷新列表 */
  reload: () => void;
}

/** 删除确认交互句柄。 */
export interface DeleteConfirm<T> {
  /** 行内删除入口：选中目标并打开确认弹窗 */
  request: (target: T) => void;
  /** 页面根部挂载的确认弹窗 */
  dialog: ReactNode;
}

/**
 * 删除二次确认交互：目标选中 → 确认 → 执行删除（toast + 关闭 + 刷新）。
 *
 * 进行中两个按钮均禁用且弹窗保留；失败（含传输异常）只提示并保留弹窗。
 *
 * @param options - 删除动作与文案
 * @returns `request` 行内删除入口；`dialog` 页面根部挂载的确认弹窗
 */
export function useDeleteConfirm<T>(options: DeleteConfirmOptions<T>): DeleteConfirm<T> {
  const { remove, title, confirmLabel, targetName, successText, failureText, reload } = options;
  const [target, setTarget] = useState<T | null>(null);
  const [deleting, setDeleting] = useState(false);

  /** 执行删除 */
  const confirm = async () => {
    const current = target;
    if (!current) return;
    setDeleting(true);
    await runListAction({
      run: () => remove(current),
      successText,
      failureText,
      onSuccess: () => {
        setTarget(null);
        reload();
      },
      onSettled: () => setDeleting(false),
    });
  };

  return {
    request: setTarget,
    dialog: (
      <ConfirmDialog
        open={target !== null}
        title={title}
        description={target ? targetName(target) : ""}
        confirmLabel={confirmLabel}
        busy={deleting}
        onCancel={() => setTarget(null)}
        onConfirm={() => void confirm()}
      />
    ),
  };
}
