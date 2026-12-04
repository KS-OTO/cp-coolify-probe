"use client";

import { useEffect, useState } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { adminListRoleOptions } from "@/actions/roles";
import {
  adminDeleteUser,
  adminForceLogoutUser,
  adminResetPassword,
  adminResetUserTwoFactor,
  adminToggleUserStatus,
  adminUpdateUserRole,
} from "@/actions/users";
import { ConfirmDialog, runListAction } from "@/components/admin/list-layout";
import { Button } from "@/components/ui/button";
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
import { contractInput } from "@/lib/contract/input";

import { BanUserDialog, type BanSubmitInput } from "./ban-user-dialog";

/** 账户操作卡入参（详情数据的最小投影；变更经 onCompleted 触发父级重载） */
export interface UserActionsCardProps {
  userId: string;
  /** 当前角色（角色目录白名单校验由 procedure 接管） */
  role: string;
  /** 当前封禁状态（true=已禁用） */
  banned: boolean;
  /** twoFactor 插件：是否已启用 */
  twoFactorEnabled: boolean;
  /** 任一操作成功后回调（父级重新拉取详情） */
  onCompleted: () => void;
  /** 删除成功回调（父级跳转回列表——目标已软删，详情不可再读） */
  onDeleted: () => void;
}

type ConfirmState =
  | { kind: "none" }
  | { kind: "enable" }
  | { kind: "reset" }
  | { kind: "resetTwoFactor" }
  | { kind: "logout" }
  | { kind: "delete" };

type ActiveConfirm = Exclude<ConfirmState["kind"], "none">;

type DetailContent = ReturnType<typeof useIntlayer<"admin-user-detail">>;

interface ConfirmMeta {
  title: string;
  description: string;
  destructive: boolean;
}

/** 危险操作按钮行（禁用/启用、重置密码、强制下线） */
function DangerActionsRow({
  banned,
  twoFactorEnabled,
  onAction,
}: {
  banned: boolean;
  twoFactorEnabled: boolean;
  onAction: (kind: ActiveConfirm | "ban") => void;
}): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant={banned ? "outline" : "destructive"}
        onClick={() => onAction(banned ? "enable" : "ban")}
      >
        {banned ? String(content.enableAction) : String(content.banAction)}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => onAction("reset")}>
        {String(content.resetPassword)}
      </Button>
      {twoFactorEnabled ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onAction("resetTwoFactor")}
        >
          {String(content.resetTwoFactor)}
        </Button>
      ) : null}
      <Button type="button" size="sm" variant="outline" onClick={() => onAction("logout")}>
        {String(content.forceLogout)}
      </Button>
      <Button type="button" size="sm" variant="destructive" onClick={() => onAction("delete")}>
        {String(content.deleteUser)}
      </Button>
    </div>
  );
}

/** 角色编辑行：本地草稿 + 保存（SELF/LAST_ADMIN/目录白名单由 procedure 接管） */
function RoleEditor({
  role,
  roleOptions,
  saving,
  onSave,
}: {
  role: string;
  /** A-64：角色目录（含自定义/禁用角色），不再硬编码三角色 */
  roleOptions: Array<{ name: string; enabled: boolean }>;
  saving: boolean;
  onSave: (role: string) => void;
}): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  const [draft, setDraft] = useState(role);
  // 当前角色可能不在目录内（历史数据）——并入候选，避免 Select 空显
  const options = roleOptions.some((option) => option.name === role)
    ? roleOptions
    : [{ name: role, enabled: true }, ...roleOptions];
  return (
    <div className="flex items-end gap-2">
      <div className="flex-1 space-y-1">
        <Label htmlFor="user-detail-role">{content.labelRole}</Label>
        <Select value={draft} onValueChange={setDraft}>
          <SelectTrigger id="user-detail-role" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.name} value={option.name}>
                {option.enabled ? option.name : `${option.name}${content.roleDisabledSuffix}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button
        type="button"
        size="sm"
        disabled={saving || draft === role}
        onClick={() => onSave(draft)}
      >
        {saving ? <Spinner data-icon="inline-start" /> : null}
        {String(content.roleSave)}
      </Button>
    </div>
  );
}

/** 一次性密码展示盒（仅重置成功后出现；复制走剪贴板） */
function OneTimePasswordBox({ password }: { password: string }): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      toast.success(String(content.copied));
    } catch {
      toast.error(String(content.copyFailed));
    }
  };
  return (
    <div className="space-y-1 rounded-md border p-3">
      <p className="text-sm text-muted-foreground">{String(content.oneTimePassword)}</p>
      <div className="flex items-center gap-2">
        <Input readOnly value={password} />
        <Button type="button" size="sm" variant="outline" onClick={() => void handleCopy()}>
          {String(content.copied)}
        </Button>
      </div>
    </div>
  );
}

/** 二次确认弹窗元数据（kind → 标题/描述/危险样式） */
function buildConfirmMeta(kind: ActiveConfirm, content: DetailContent): ConfirmMeta {
  const metaByKind: Record<ActiveConfirm, ConfirmMeta> = {
    enable: {
      title: String(content.enableAction),
      description: String(content.enableConfirmDesc),
      destructive: false,
    },
    reset: {
      title: String(content.resetPassword),
      description: String(content.resetConfirmDesc),
      destructive: true,
    },
    resetTwoFactor: {
      title: String(content.resetTwoFactor),
      description: String(content.resetTwoFactorConfirmDesc),
      destructive: true,
    },
    logout: {
      title: String(content.forceLogout),
      description: String(content.forceLogoutConfirmDesc),
      destructive: true,
    },
    delete: {
      title: String(content.deleteUser),
      description: String(content.deleteConfirmDesc),
      destructive: true,
    },
  };
  return metaByKind[kind];
}

/** 确认动作执行器（分支分发到对应薄壳 action；成功后刷新详情） */
async function runConfirmedAction(
  kind: ActiveConfirm,
  userId: string,
  content: DetailContent,
  onPassword: (password: string) => void,
  onCompleted: () => void,
  onDeleted: () => void,
): Promise<void> {
  const actions: Record<ActiveConfirm, () => Promise<unknown>> = {
    enable: () =>
      runListAction({
        run: () => adminToggleUserStatus({ userId, disabled: false }),
        successText: String(content.statusUpdated),
        failureText: String(content.actionFailed),
        onSuccess: onCompleted,
      }),
    reset: () =>
      runListAction({
        run: async () => {
          const res = await adminResetPassword({ userId });
          if (res.ok && res.data) {
            onPassword(contractInput<{ password: string }>(res.data).password);
          }
          return res;
        },
        successText: String(content.passwordReset),
        failureText: String(content.actionFailed),
      }),
    resetTwoFactor: () =>
      runListAction({
        run: async () => adminResetUserTwoFactor({ userId }),
        successText: String(content.twoFactorReset),
        failureText: String(content.actionFailed),
        onSuccess: onCompleted,
      }),
    logout: () =>
      runListAction({
        run: async () => {
          const res = await adminForceLogoutUser(userId);
          if (res.ok && res.data) {
            toast.success(
              String(content.forceLoggedOut).replace(
                "{count}",
                String(contractInput<{ revokedCount: number }>(res.data).revokedCount),
              ),
            );
          }
          return res;
        },
        successText: String(content.forceLogout),
        failureText: String(content.actionFailed),
        onSuccess: onCompleted,
      }),
    delete: () =>
      // A-64：软删 + 匿名化 + 凭证吊销由 procedure/DAL 事务完成；LAST_ADMIN → 409
      runListAction({
        run: async () => adminDeleteUser(userId),
        successText: String(content.deleteUser),
        failureText: String(content.actionFailed),
        onSuccess: onDeleted,
      }),
  };
  await actions[kind]();
}

/**
 * #138 账户操作区：改角色 / 禁用·启用 / 重置密码（一次性密码展示）/
 * 强制下线全部会话。SELF/LAST_ADMIN 等守卫由 procedure 层接管；
 * 任一操作成功后回调父级刷新详情。
 */
/**
 * A-64：加载系统角色目录作为角色候选（失败/空目录回退当前角色单选项）。
 *
 * @param role - 当前用户角色（回退候选）
 * @returns 角色候选列表
 */
function useRoleCatalog(role: string): Array<{ name: string; enabled: boolean }> {
  const [roleOptions, setRoleOptions] = useState<Array<{ name: string; enabled: boolean }>>([
    { name: role, enabled: true },
  ]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await adminListRoleOptions();
      if (cancelled || !res.ok || !Array.isArray(res.data)) return;
      const options = contractInput<Array<{ name: string; enabled: boolean }>>(res.data);
      if (options.length > 0) setRoleOptions(options);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return roleOptions;
}

// oxlint-disable-next-line max-lines-per-function -- 账户操作卡 JSX 组合（对话框/按钮/密码框）
export function UserActionsCard({
  userId,
  role,
  banned,
  twoFactorEnabled,
  onCompleted,
  onDeleted,
}: UserActionsCardProps): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  const [roleSaving, setRoleSaving] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState>({ kind: "none" });
  const [banOpen, setBanOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const roleOptions = useRoleCatalog(role);

  const meta = confirm.kind === "none" ? null : buildConfirmMeta(confirm.kind, content);

  const handleSaveRole = async (nextRole: string) => {
    setRoleSaving(true);
    await runListAction({
      run: () => adminUpdateUserRole({ userId, role: nextRole }),
      successText: String(content.roleUpdated),
      failureText: String(content.roleUpdated),
      onSuccess: onCompleted,
      onSettled: () => setRoleSaving(false),
    });
  };

  const runConfirm = async () => {
    if (confirm.kind === "none") return;
    const kind = confirm.kind;
    setBusy(true);
    try {
      await runConfirmedAction(kind, userId, content, setGeneratedPassword, onCompleted, onDeleted);
    } finally {
      setBusy(false);
      setConfirm({ kind: "none" });
    }
  };

  /** 封禁提交：原因（≤256）+ 可选时长（秒，契约 `banExpiresIn`） */
  const runBan = async (input: BanSubmitInput) => {
    setBusy(true);
    try {
      await runListAction({
        run: () =>
          adminToggleUserStatus({
            userId,
            disabled: true,
            banReason: input.banReason,
            ...(input.banExpiresIn !== undefined ? { banExpiresIn: input.banExpiresIn } : {}),
          }),
        successText: String(content.statusUpdated),
        failureText: String(content.statusUpdated),
        onSuccess: onCompleted,
      });
    } finally {
      setBusy(false);
      setBanOpen(false);
    }
  };

  /** 危险操作分发：封禁走原因/时长弹窗，其余走二次确认 */
  const handleDangerAction = (kind: ActiveConfirm | "ban") => {
    if (kind === "ban") {
      setBanOpen(true);
      return;
    }
    setConfirm({ kind });
  };

  return (
    <div className="flex flex-col gap-3">
      <RoleEditor
        role={role}
        roleOptions={roleOptions}
        saving={roleSaving}
        onSave={(nextRole) => {
          void handleSaveRole(nextRole);
        }}
      />

      <DangerActionsRow
        banned={banned}
        twoFactorEnabled={twoFactorEnabled}
        onAction={handleDangerAction}
      />

      {generatedPassword ? <OneTimePasswordBox password={generatedPassword} /> : null}

      {/* key 按 open 状态重建：每次打开恢复默认草稿（避免 effect 内 setState） */}
      <BanUserDialog
        key={banOpen ? "ban-open" : "ban-closed"}
        open={banOpen}
        busy={busy}
        onOpenChange={setBanOpen}
        onSubmit={(input) => {
          void runBan(input);
        }}
      />

      <ConfirmDialog
        open={meta !== null}
        title={meta?.title ?? ""}
        description={meta?.description ?? ""}
        confirmLabel={String(content.confirm)}
        busy={busy}
        destructive={meta?.destructive ?? true}
        onCancel={() => setConfirm({ kind: "none" })}
        onConfirm={() => {
          void runConfirm();
        }}
      />
    </div>
  );
}
