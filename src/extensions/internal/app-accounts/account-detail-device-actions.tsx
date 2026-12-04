"use client";

/**
 * A13 设备写动作弹窗：解绑（需精确输入设备名）与强制下线（二次确认）。
 *
 * 从 `account-detail-view.tsx` 拆出，避免页面容器同时持有五个弹窗状态与
 * 十个渲染分支（React Doctor `no-giant-component` / `no-high-complexity`）。
 * 两者都是自包含单元：状态在弹窗内部，成功后只回传被操作的设备 id。
 */

import { useState } from "react";

import { ConfirmDialog } from "@/components/admin/list-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { client } from "@/lib/api/client";
import { asRecord } from "@/lib/json";

import type { AccountDevice, DetailContent } from "./account-detail-sections";

/** 从 oRPC 错误里读出契约字段名（用于区分「确认名不匹配」与其它失败） */
function readErrorField(error: unknown): string | null {
  const field = asRecord(asRecord(error).data).field;
  return typeof field === "string" ? field : null;
}

/** 读出契约错误码（解绑失败时回显给操作者） */
function readErrorCode(error: unknown): string {
  const code = asRecord(error).code;
  return typeof code === "string" ? code : "INTERNAL_ERROR";
}

/** 提交解绑请求：成功回调 `onDone`，失败把提示写回弹窗 */
async function runUnbind(args: {
  accountId: string;
  target: AccountDevice | null;
  content: DetailContent;
  confirmName: string;
  reason: string;
  onDone: (deviceId: string) => void;
  setBusy: (value: boolean) => void;
  setError: (value: string | null) => void;
}): Promise<void> {
  const { accountId, target, content, confirmName, reason, onDone, setBusy, setError } = args;
  if (target === null) return;
  setBusy(true);
  setError(null);
  try {
    await client.devicesAdmin.unbind({
      accountId,
      deviceId: target.deviceId,
      confirmName,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    });
    onDone(target.deviceId);
  } catch (e) {
    const field = readErrorField(e);
    setError(field === "confirmName" ? content.errConfirmMismatch.value : readErrorCode(e));
  } finally {
    setBusy(false);
  }
}

/**
 * 解绑设备弹窗。
 *
 * @param props.accountId - 归属账号
 * @param props.target - 待解绑设备（null 时关闭）
 * @param props.content - 字典
 * @param props.onClose - 取消/关闭
 * @param props.onDone - 解绑成功（参数为设备 id）
 */
export function UnbindDeviceDialog(props: {
  accountId: string;
  target: AccountDevice | null;
  content: DetailContent;
  onClose: () => void;
  onDone: (deviceId: string) => void;
}): React.ReactNode {
  const { accountId, target, content, onClose, onDone } = props;
  const [confirmName, setConfirmName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = () =>
    runUnbind({
      accountId,
      target,
      content,
      confirmName,
      reason,
      onDone,
      setBusy,
      setError,
    });

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{content.unbindTitle.value}</DialogTitle>
          <DialogDescription>
            {content.unbindDesc.value} {target?.name ?? ""}
          </DialogDescription>
        </DialogHeader>
        <UnbindFields
          content={content}
          targetName={target?.name ?? ""}
          confirmName={confirmName}
          reason={reason}
          error={error}
          onConfirmName={setConfirmName}
          onReason={setReason}
        />
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {content.cancel.value}
          </Button>
          <Button
            variant="destructive"
            disabled={busy || confirmName !== (target?.name ?? "")}
            onClick={() => void submit()}
          >
            {busy ? content.busy.value : content.confirm.value}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 强制下线确认弹窗。
 *
 * @param props.accountId - 归属账号
 * @param props.target - 目标设备（null 时关闭）
 * @param props.content - 字典
 * @param props.onClose - 取消/关闭
 * @param props.onDone - 成功回调（参数为设备 id）
 * @param props.onFailed - 失败回调（网络/服务端错误）
 */
export function ForceLogoutDialog(props: {
  accountId: string;
  target: AccountDevice | null;
  content: DetailContent;
  onClose: () => void;
  onDone: (deviceId: string) => void;
  onFailed: () => void;
}): React.ReactNode {
  const { accountId, target, content, onClose, onDone, onFailed } = props;
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (target === null) return;
    setBusy(true);
    try {
      await client.devicesAdmin.forceLogout({ accountId, deviceId: target.deviceId });
      onDone(target.deviceId);
    } catch {
      onFailed();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={target !== null}
      title={content.forceLogoutTitle.value}
      description={`${content.forceLogoutDesc.value} ${target?.name ?? ""}`}
      confirmLabel={content.confirm.value}
      busyLabel={content.busy.value}
      busy={busy}
      onCancel={onClose}
      onConfirm={() => void submit()}
    />
  );
}

/**
 * 解绑弹窗的表单字段（确认名 + 原因 + 错误提示）。
 *
 * @param props.content - 字典
 * @param props.targetName - 目标设备名（确认输入占位符）
 * @param props.confirmName - 已输入的确认名
 * @param props.reason - 已输入的原因
 * @param props.error - 失败提示
 * @param props.onConfirmName - 确认名变更
 * @param props.onReason - 原因变更
 */
function UnbindFields(props: {
  content: DetailContent;
  targetName: string;
  confirmName: string;
  reason: string;
  error: string | null;
  onConfirmName: (value: string) => void;
  onReason: (value: string) => void;
}): React.ReactNode {
  const { content, targetName, confirmName, reason, error, onConfirmName, onReason } = props;

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="unbind-confirm">{content.confirmNameLabel.value}</Label>
        <Input
          id="unbind-confirm"
          value={confirmName}
          placeholder={targetName}
          onChange={(event) => onConfirmName(event.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="unbind-reason">{content.reasonLabel.value}</Label>
        <Input
          id="unbind-reason"
          value={reason}
          maxLength={200}
          placeholder={content.reasonPlaceholder.value}
          onChange={(event) => onReason(event.target.value)}
        />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
