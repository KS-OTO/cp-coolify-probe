"use client";

/**
 * API Key 页面公共层（A06 Admin 全平台 / U05 本人）。
 *
 * 两页共用「吊销二次确认」交互：目标选中 → 二次确认 → 执行吊销（toast + 关闭 + 刷新）。
 * 差异（权限点、数据源、列表列与一次性明文展示）留在各页，由 props 表达：
 * - `dictionary`：admin 读 `admin-api-keys` 字典（管理台文案），dashboard 读 `api-keys`；
 * - `revoke`：admin 走 `adminRevokeApiKey`（管理员可代吊销），dashboard 走 `revokeApiKeyAction`（仅本人）；
 * - 列表本身的列定义与一次性明文展示（创建后仅展示一次）不在本层，避免两种数据形状互相迁就。
 */

import { useState } from "react";
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { runListAction, type ListActionResult } from "@/components/admin/list-layout";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** 操作目标（仅需主键，不关心两种列表项形状差异）。 */
export interface ApiKeyRevokeTarget {
  /** Key 主键 */
  id: string;
}

/** 确认弹窗文案（由各 hook 从各自字典取，避免把 intlayer 类型渗进通用层）。 */
interface ApiKeyConfirmCopy {
  title: ReactNode;
  description: ReactNode;
  confirm: ReactNode;
  busy: ReactNode;
  cancel: ReactNode;
  /** 确认按钮是否走危险样式（删除/吊销 true；续期 false） */
  destructive?: boolean;
}

/** 通用确认交互参数（吊销 / 删除共用）。 */
interface ApiKeyConfirmOptions {
  /** 执行动作（Server Action 调用） */
  run: (id: string) => Promise<ListActionResult>;
  /** 成功提示文案 */
  successText: string;
  /** 失败兜底文案（服务端未给 message 时使用） */
  failureText: string;
  /** 成功后刷新列表 */
  reload: () => void;
  /** 弹窗文案 */
  copy: ApiKeyConfirmCopy;
}

/** 确认交互句柄。 */
export interface ApiKeyRevoke {
  /** 行内入口：选中目标并打开确认弹窗 */
  request: (target: ApiKeyRevokeTarget) => void;
  /** 页面根部挂载的确认弹窗 */
  dialog: ReactNode;
}

/** 吊销确认交互参数。 */
export interface ApiKeyRevokeOptions {
  /** 字典命名空间：admin 管理台 / dashboard 个人页 */
  dictionary: "admin-api-keys" | "api-keys";
  /** 执行吊销（Server Action 调用） */
  revoke: (id: string) => Promise<ListActionResult>;
  /** 成功提示文案 */
  successText: string;
  /** 失败兜底文案（服务端未给 message 时使用） */
  failureText: string;
  /** 成功后刷新列表 */
  reload: () => void;
}

/** 删除确认交互参数（仅管理台：已吊销 Key 物理删除）。 */
export interface ApiKeyDeleteOptions {
  /** 字典命名空间（仅 admin 管理台提供删除入口） */
  dictionary: "admin-api-keys";
  /** 执行删除（Server Action 调用） */
  remove: (id: string) => Promise<ListActionResult>;
  /** 成功提示文案 */
  successText: string;
  /** 失败兜底文案（服务端未给 message 时使用） */
  failureText: string;
  /** 成功后刷新列表 */
  reload: () => void;
}

/**
 * 通用二次确认交互：目标选中 → 确认 → 执行（toast + 关闭 + 刷新）。
 *
 * 进行中两个按钮均禁用且弹窗保留；失败（含传输异常）只提示并保留弹窗，
 * 取消则关闭且不发请求。
 *
 * @param options - 动作、文案与刷新回调
 * @returns `request` 行内入口；`dialog` 页面根部挂载的确认弹窗
 */
function useApiKeyConfirm(options: ApiKeyConfirmOptions): ApiKeyRevoke {
  const { run, successText, failureText, reload, copy } = options;
  const [target, setTarget] = useState<ApiKeyRevokeTarget | null>(null);
  const [busy, setBusy] = useState(false);

  /** 执行动作（成功关闭弹窗并刷新） */
  const confirm = async () => {
    const current = target;
    if (!current) return;
    setBusy(true);
    await runListAction({
      run: () => run(current.id),
      successText,
      failureText,
      onSuccess: () => {
        setTarget(null);
        reload();
      },
      onSettled: () => setBusy(false),
    });
  };

  return {
    request: setTarget,
    dialog: (
      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          void (!open && setTarget(null));
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.title}</AlertDialogTitle>
            <AlertDialogDescription>{copy.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setTarget(null)}>{copy.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant={copy.destructive === false ? "default" : "destructive"}
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void confirm();
              }}
            >
              {busy ? copy.busy : copy.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
  };
}

/**
 * 吊销二次确认交互（管理台 / 个人页共用）。
 *
 * @param options - 字典命名空间、吊销调用与文案
 * @returns `request` 行内吊销入口；`dialog` 页面根部挂载的确认弹窗
 */
export function useApiKeyRevoke(options: ApiKeyRevokeOptions): ApiKeyRevoke {
  const content = useIntlayer(options.dictionary);
  return useApiKeyConfirm({
    run: options.revoke,
    successText: options.successText,
    failureText: options.failureText,
    reload: options.reload,
    copy: {
      title: content.confirmRevokeTitle,
      description: content.confirmRevokeDesc,
      confirm: content.actionRevoke,
      busy: content.revoking,
      cancel: content.cancel,
    },
  });
}

/**
 * 删除已吊销 Key 的二次确认交互（仅管理台，#135）。
 *
 * 与吊销分开放置：删除只对 `revoked` 行开放，文案强调「记录被物理移除」，
 * 避免把两个不可逆程度不同的操作塞进同一个确认框。
 *
 * @param options - 删除调用与文案
 * @returns `request` 行内删除入口；`dialog` 页面根部挂载的确认弹窗
 */
export function useApiKeyDelete(options: ApiKeyDeleteOptions): ApiKeyRevoke {
  const content = useIntlayer(options.dictionary);
  return useApiKeyConfirm({
    run: options.remove,
    successText: options.successText,
    failureText: options.failureText,
    reload: options.reload,
    copy: {
      title: content.confirmDeleteTitle,
      description: content.confirmDeleteDesc,
      confirm: content.actionDelete,
      busy: content.deleting,
      cancel: content.cancel,
    },
  });
}

/** 续期确认交互参数（仅管理台：active Key 延长一年）。 */
export interface ApiKeyRenewOptions {
  /** 字典命名空间（仅 admin 管理台提供续期入口） */
  dictionary: "admin-api-keys";
  /** 执行续期（Server Action 调用） */
  renew: (id: string) => Promise<ListActionResult>;
  /** 成功提示文案 */
  successText: string;
  /** 失败兜底文案（服务端未给 message 时使用） */
  failureText: string;
  /** 成功后刷新列表 */
  reload: () => void;
}

/**
 * 续期二次确认交互（#136）。
 *
 * 与前两者共用确认流程；差异只在文案与非危险按钮样式——续期不销毁凭据，
 * 用默认样式避免和吊销/删除的危险语义混淆。
 *
 * @param options - 续期调用与文案
 * @returns `request` 行内续期入口；`dialog` 页面根部挂载的确认弹窗
 */
export function useApiKeyRenew(options: ApiKeyRenewOptions): ApiKeyRevoke {
  const content = useIntlayer(options.dictionary);
  return useApiKeyConfirm({
    run: options.renew,
    successText: options.successText,
    failureText: options.failureText,
    reload: options.reload,
    copy: {
      title: content.confirmRenewTitle,
      description: content.confirmRenewDesc,
      confirm: content.actionRenew,
      busy: content.renewing,
      cancel: content.cancel,
      destructive: false,
    },
  });
}
