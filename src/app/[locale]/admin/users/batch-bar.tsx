"use client";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import type { RoleOption } from "./user-dialogs";

/** 批量动作上限（与后端 adminBatch* schema 的 ids max(50) 对齐） */
export const BATCH_LIMIT = 50;

/** 批量改状态的目标值 */
export type BatchStatusValue = "enable" | "disable";

/**
 * 批量编辑弹窗类型：状态 / 角色（删除走危险色 ConfirmDialog，单独渲染）。
 */
export type BatchDialogKind = "status" | "role";

/**
 * 批量操作条：选中行后展示已选数量与三个批量动作入口。
 *
 * @param props - 已选数量与动作回调
 * @returns 批量操作条 JSX
 */
export function BatchBar({
  count,
  onStatus,
  onRole,
  onDelete,
  onClear,
}: {
  count: number;
  onStatus: () => void;
  onRole: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const content = useIntlayer("admin-users");
  return (
    <section
      aria-label={String(content.selectedCount).replace("{count}", String(count))}
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2"
    >
      <span className="text-sm text-muted-foreground">
        {content.selectedCount.replace("{count}", String(count))}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={onStatus}>
          {content.batchStatus}
        </Button>
        <Button size="sm" variant="outline" onClick={onRole}>
          {content.batchRole}
        </Button>
        <Button size="sm" variant="destructive" onClick={onDelete}>
          {content.batchDelete}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClear}>
          {content.batchClear}
        </Button>
      </div>
    </section>
  );
}

/**
 * 批量改状态 / 批量改角色弹窗（单一批次超限与无选中由调用方拦截）。
 *
 * @param props - 弹窗类型、已选数量、目标值与回调
 * @returns 批量编辑弹窗 JSX
 */
// oxlint-disable-next-line max-lines-per-function -- 弹窗 JSX：状态/角色两种模式的字段切换与页脚共用同一 Dialog 骨架
export function BatchEditDialog({
  kind,
  count,
  status,
  role,
  roleOptions,
  busy,
  onStatusChange,
  onRoleChange,
  onCancel,
  onConfirm,
}: {
  kind: BatchDialogKind | null;
  count: number;
  status: BatchStatusValue;
  role: string;
  roleOptions: RoleOption[];
  busy: boolean;
  onStatusChange: (value: BatchStatusValue) => void;
  onRoleChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const content = useIntlayer("admin-users");
  const shared = useIntlayer("admin-pages");
  return (
    <Dialog
      open={kind !== null}
      onOpenChange={(open) => {
        void (!open && onCancel());
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "status" ? content.batchStatus : content.batchRole}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {content.selectedCount.replace("{count}", String(count))}
        </p>
        {kind === "status" ? (
          <div className="space-y-2">
            <Label>{content.batchStatusLabel}</Label>
            <Select
              value={status}
              onValueChange={(value) => onStatusChange(value === "disable" ? "disable" : "enable")}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="enable">{content.batchStatusEnable}</SelectItem>
                <SelectItem value="disable">{content.batchStatusDisable}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {kind === "role" ? (
          <div className="space-y-2">
            <Label>{content.batchRoleLabel}</Label>
            <Select value={role} onValueChange={onRoleChange}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roleOptions.map((option) => (
                  <SelectItem key={option.name} value={option.name}>
                    {option.name}
                    {!option.enabled ? content.optionDisabled : null}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {shared["admin-pages.cancel"]}
          </Button>
          <Button onClick={onConfirm} disabled={busy}>
            {busy ? shared["admin-pages.saving"] : content.batchConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
