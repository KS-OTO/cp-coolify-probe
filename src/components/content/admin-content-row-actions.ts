"use client";

/**
 * 内容行操作原语：启停与删除（二次确认）的状态机与回调。
 *
 * 由 `admin-content-atoms` 再导出（对外导入路径不变）；拆分只为控制单文件体积。
 */
import { useState } from "react";

import { runListAction, type ListActionResult } from "@/components/admin/list-layout";
import { displayText } from "@/lib/text";

/** 行操作成功提示文案 */
export interface ContentRowActionLabels {
  /** 启停成功提示（缺省「状态已更新」） */
  toggled?: unknown;
  /** 删除成功提示（缺省「删除成功」） */
  deleted?: unknown;
}

/** 行操作状态与回调 */
export interface ContentRowActions<T> {
  /** 待删除行（null 表示未打开确认弹窗） */
  deleteTarget: T | null;
  /** 删除进行中 */
  deleting: boolean;
  /** 启停该行（成功后刷新列表） */
  toggleRow: (row: T) => void;
  /** 打开删除确认 */
  requestDelete: (row: T) => void;
  /** 关闭删除确认 */
  cancelDelete: () => void;
  /** 确认删除（成功后关闭确认并刷新列表） */
  confirmDelete: () => void;
}

/** 行操作参数 */
export interface UseContentRowActionsOptions<T> {
  /** 重新加载当前页 */
  reload: () => void;
  /** 启停动作（通常为 Server Action 调用） */
  toggle: (row: T) => Promise<ListActionResult>;
  /** 删除动作 */
  remove: (row: T) => Promise<ListActionResult>;
  /** 页面字典文案 */
  labels: ContentRowActionLabels;
}

/**
 * 内容行操作状态：启停与删除（二次确认）。
 *
 * toast 与失败兜底统一走公共层 {@link runListAction}（传输异常同样收敛为失败提示，
 * 不让进行态卡死）；删除成功后关闭确认弹窗并刷新列表。
 *
 * @param options - 行操作参数
 * @returns 行操作状态与回调
 */
export function useContentRowActions<T extends { id: string; isActive: boolean }>(
  options: UseContentRowActionsOptions<T>,
): ContentRowActions<T> {
  const { reload, toggle, remove, labels } = options;
  const [deleteTarget, setDeleteTarget] = useState<T | null>(null);
  const [deleting, setDeleting] = useState(false);

  const toggleRow = (row: T) => {
    void runListAction({
      run: () => toggle(row),
      successText: displayText(labels.toggled ?? "状态已更新"),
      failureText: "操作失败",
      onSuccess: reload,
    });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    setDeleting(true);
    void runListAction({
      run: () => remove(deleteTarget),
      successText: displayText(labels.deleted ?? "删除成功"),
      failureText: "删除失败",
      onSuccess: () => {
        setDeleteTarget(null);
        reload();
      },
      // 进行态复位收敛在 finally 语义的 onSettled（异常时避免永久 pending）
      onSettled: () => setDeleting(false),
    });
  };

  return {
    deleteTarget,
    deleting,
    toggleRow,
    requestDelete: setDeleteTarget,
    cancelDelete: () => setDeleteTarget(null),
    confirmDelete,
  };
}
