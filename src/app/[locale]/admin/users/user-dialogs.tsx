"use client";

import type { ReactNode } from "react";

import { Copy } from "lucide-react";
import { useIntlayer } from "next-intlayer";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

import type { UsersDictionary } from "./user-table";

/** 角色目录项（adminListRoles 投影；enabled=false 表示角色已停用） */
export interface RoleOption {
  name: string;
  enabled: boolean;
}

/** 新建用户弹窗状态 */
export interface CreateModalState {
  open: boolean;
  email: string;
  name: string;
  role: string;
  generatedPassword: string | null;
}

/** 编辑用户弹窗状态（A02：姓名 + 角色；original* 用于只提交实际变更的字段） */
export interface EditModalState {
  open: boolean;
  userId: string;
  name: string;
  role: string;
  originalName: string;
  originalRole: string;
}

/** 重置密码弹窗状态 */
export interface ResetModalState {
  open: boolean;
  userId: string;
  userName: string;
  generatedPassword: string | null;
}

/**
 * 重置密码弹窗状态区：生成中 / 确认文案 / 一次性密码展示。
 *
 * @param generatedPassword - 服务端生成的一次性密码（null 表示尚未生成）
 * @param resetLoading - 是否正在请求生成
 * @param content - admin-users 字典
 * @param onCopy - 复制一次性密码回调
 * @returns 弹窗主体 JSX
 */
function renderResetPasswordState(
  generatedPassword: string | null,
  resetLoading: boolean,
  content: UsersDictionary,
  onCopy: () => void,
): ReactNode {
  if (generatedPassword === null) {
    if (resetLoading) {
      return (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          {content.generatingPassword}
        </div>
      );
    }
    return (
      <>
        <p className="text-sm font-medium">{content.resetPasswordConfirm}</p>
        <p className="text-sm text-muted-foreground">{content.resetPasswordConfirmDesc}</p>
      </>
    );
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">{content.generatedPasswordLabel}</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 rounded-md border bg-muted px-3 py-2 text-sm font-mono break-all">
          {generatedPassword}
        </code>
        <Button variant="outline" size="sm" onClick={onCopy}>
          <Copy className="size-4" aria-hidden="true" />
          {content.copyPassword}
        </Button>
      </div>
    </>
  );
}

/**
 * 新建用户弹窗（A-49）：邮箱 / 姓名 / 角色 → 服务端生成一次性密码 →
 * 展示密码（仅一次）并提示「首登强制改密 + 线下交付」。
 *
 * @param props - 弹窗状态、角色目录与回调
 * @returns 新建用户弹窗 JSX
 */
// oxlint-disable-next-line max-lines-per-function -- 弹窗 JSX：表单/一次性密码展示/复制三段共用同一 Modal 状态
export function CreateUserDialog({
  createModal,
  roleOptions,
  creating,
  onOpenChange,
  onFieldChange,
  onCreate,
  onCopy,
}: {
  createModal: CreateModalState;
  roleOptions: RoleOption[];
  creating: boolean;
  onOpenChange: (open: boolean) => void;
  onFieldChange: (patch: { email?: string; name?: string; role?: string }) => void;
  onCreate: () => void;
  onCopy: () => void;
}) {
  const content = useIntlayer("admin-users");
  const shared = useIntlayer("admin-pages");
  const done = createModal.generatedPassword !== null;
  return (
    <Dialog open={createModal.open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{done ? content.msgUserCreated : content.createUserTitle}</DialogTitle>
        </DialogHeader>
        {done ? (
          <>
            <p className="text-sm text-muted-foreground">{content.createPasswordLabel}</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-md border bg-muted px-3 py-2 text-sm font-mono break-all">
                {createModal.generatedPassword}
              </code>
              <Button variant="outline" size="sm" onClick={onCopy}>
                <Copy className="size-4" aria-hidden="true" />
                {content.copyPassword}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{content.createNotifyNotSent}</p>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{content.createUserDesc}</p>
            <div className="space-y-2">
              <Label htmlFor="create-user-email">{content.colEmail}</Label>
              <Input
                id="create-user-email"
                type="email"
                autoComplete="off"
                value={createModal.email}
                onChange={(event) => onFieldChange({ email: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-user-name">{content.colName}</Label>
              <Input
                id="create-user-name"
                type="text"
                autoComplete="off"
                value={createModal.name}
                onChange={(event) => onFieldChange({ name: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="create-user-role">{content.colRole}</Label>
              <Select
                value={createModal.role}
                onValueChange={(value) => onFieldChange({ role: value })}
              >
                <SelectTrigger id="create-user-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roleOptions.map((option) => (
                    <SelectItem key={option.name} value={option.name}>
                      {option.enabled ? option.name : `${option.name}${content.optionDisabled}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
        <DialogFooter>
          {done ? (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {shared["admin-pages.cancel"]}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {shared["admin-pages.cancel"]}
              </Button>
              <Button
                onClick={onCreate}
                disabled={creating || !createModal.email.trim() || !createModal.name.trim()}
              >
                {creating ? content.creating : content.actionCreateUser}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 编辑用户弹窗（A02）：姓名（trim 1~80）+ 角色（系统角色目录）。
 *
 * 保存时只提交实际变更的字段：姓名经 `adminUpdateUserName`，角色经
 * `adminUpdateUserRole`（SELF / LAST_ADMIN / 目录白名单由 procedure 接管）。
 *
 * @param props - 弹窗状态、角色目录与回调
 * @returns 编辑用户弹窗 JSX
 */
export function EditUserDialog({
  editModal,
  roleOptions,
  saving,
  onOpenChange,
  onFieldChange,
  onSave,
}: {
  editModal: EditModalState;
  roleOptions: RoleOption[];
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onFieldChange: (patch: { name?: string; role?: string }) => void;
  onSave: () => void;
}) {
  const content = useIntlayer("admin-users");
  const shared = useIntlayer("admin-pages");
  return (
    <Dialog open={editModal.open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{content.drawerEditUser}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="edit-user-name">{content.colName}</Label>
          <Input
            id="edit-user-name"
            type="text"
            autoComplete="off"
            value={editModal.name}
            onChange={(event) => onFieldChange({ name: event.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label>{content.colRole}</Label>
          <Select value={editModal.role} onValueChange={(role) => onFieldChange({ role })}>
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
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {shared["admin-pages.cancel"]}
          </Button>
          <Button onClick={onSave} disabled={saving}>
            {saving ? shared["admin-pages.saving"] : content.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 重置密码抽屉（SEC-2：服务端生成一次性密码，无明文输入 / 入参）。
 *
 * @param props - 组件属性
 * @param props.resetModal - 弹窗状态（打开标记 / 用户 / 一次性密码）
 * @param props.loading - 是否正在生成密码
 * @param props.onOpenChange - 打开状态变更回调
 * @param props.onReset - 触发重置回调
 * @param props.onCopy - 复制一次性密码回调
 * @returns 重置密码弹窗 JSX
 */
export function ResetPasswordDialog({
  resetModal,
  loading,
  onOpenChange,
  onReset,
  onCopy,
}: {
  resetModal: ResetModalState;
  loading: boolean;
  onOpenChange: (open: boolean) => void;
  onReset: () => void;
  onCopy: () => void;
}) {
  const content = useIntlayer("admin-users");
  const shared = useIntlayer("admin-pages");
  return (
    <Dialog open={resetModal.open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {content.resetPasswordTitle.replace("{name}", resetModal.userName)}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {renderResetPasswordState(resetModal.generatedPassword, loading, content, onCopy)}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {shared["admin-pages.cancel"]}
          </Button>
          <Button onClick={onReset} disabled={loading || resetModal.generatedPassword !== null}>
            {loading ? shared["admin-pages.resetting"] : content.actionResetPassword}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
