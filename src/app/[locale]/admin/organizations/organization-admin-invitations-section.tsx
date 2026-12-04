"use client";

import { useState, type ReactNode } from "react";

import { RefreshCw, X } from "lucide-react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminCancelOrganizationInvitation,
  adminInviteOrganizationMember,
  type OrganizationInvitationItem,
} from "@/actions/organizations";
import { ConfirmDialog } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { toOrganizationRole, type OrganizationRole } from "./organization-admin-members-section";

/** 待处理邀请状态（仅 pending 可重发/撤销；官方 invitation.status 默认值） */
const PENDING_STATUS = "pending";

/** 邀请表单默认角色 */
const DEFAULT_ROLE: OrganizationRole = "member";

/**
 * 邀请行（邮箱 / 角色 / 状态 / 重发与撤销）。
 *
 * 仅 pending 可重发/撤销；撤销经 ConfirmDialog 二次确认。
 *
 * @param props - 邀请、忙碌态与写回调
 * @returns 表格行
 */
function InvitationRow({
  invitation,
  busy,
  onResend,
  onCancel,
}: {
  invitation: OrganizationInvitationItem;
  busy: boolean;
  onResend: (invitation: OrganizationInvitationItem) => void;
  onCancel: (invitation: OrganizationInvitationItem) => void;
}) {
  const content = useIntlayer("admin-organizations");
  const { formatDate } = useAppFormatter();
  const [confirming, setConfirming] = useState(false);
  const pending = invitation.status === PENDING_STATUS;
  return (
    <TableRow data-testid="admin-invitation-row">
      <TableCell className="font-medium">{invitation.email}</TableCell>
      <TableCell className="text-sm">{invitation.role}</TableCell>
      <TableCell className="text-sm text-muted-foreground">
        {invitation.expiresAt === null
          ? content.expiresNever
          : formatDate(new Date(invitation.expiresAt), { dateStyle: "medium" })}
      </TableCell>
      <TableCell>
        <Badge variant={pending ? "default" : "secondary"}>{invitation.status}</Badge>
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button
            disabled={busy || !pending}
            onClick={() => onResend(invitation)}
            variant="ghost"
            size="sm"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {content.actionResend}
          </Button>
          <Button
            disabled={busy || !pending}
            variant="ghost"
            size="sm"
            onClick={() => setConfirming(true)}
          >
            <X className="size-4" aria-hidden="true" />
            {content.actionCancel}
          </Button>
          <ConfirmDialog
            open={confirming}
            title={content.confirmCancelInviteTitle}
            description={content.confirmCancelInviteDesc}
            confirmLabel={content.actionCancel}
            busy={busy}
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              setConfirming(false);
              onCancel(invitation);
            }}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * 邀请表格（纯渲染；重发即官方 `createInvitation` 的 `resend:true`，A-31）。
 *
 * 撤销为破坏性操作，经 ConfirmDialog 二次确认后回调父区执行。
 *
 * @param props - 邀请、忙碌态与写回调
 * @returns 表格或空态元素
 */
function InvitationTable({
  invitations,
  busy,
  onResend,
  onCancel,
}: {
  invitations: OrganizationInvitationItem[];
  busy: boolean;
  onResend: (invitation: OrganizationInvitationItem) => void;
  onCancel: (invitation: OrganizationInvitationItem) => void;
}) {
  const content = useIntlayer("admin-organizations");
  if (invitations.length === 0) {
    return (
      <EmptyState
        type="empty"
        fullscreen={false}
        title={content.invitationsEmpty}
        description={content.invitationsEmptyHint}
      />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{content.colEmail}</TableHead>
          <TableHead>{content.colRole}</TableHead>
          <TableHead>{content.colStatus}</TableHead>
          <TableHead>{content.colExpiresAt}</TableHead>
          <TableHead className="text-right">{content.colActions}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invitations.map((invitation) => (
          <InvitationRow
            key={invitation.id}
            invitation={invitation}
            busy={busy}
            onResend={onResend}
            onCancel={onCancel}
          />
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * 邀请表单（邮箱/角色为本地状态；提交即清空邮箱，角色保留便于连续操作）。
 *
 * @param props - 忙碌态与提交回调
 * @returns 表单
 */
function InviteForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (email: string, role: OrganizationRole, resend: boolean) => void;
}) {
  const content = useIntlayer("admin-organizations");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrganizationRole>(DEFAULT_ROLE);

  const submit = (resend: boolean) => {
    const value = email.trim();
    if (!value) {
      toast.error(content.emailRequired);
      return;
    }
    setEmail("");
    onSubmit(value, role, resend);
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex min-w-52 flex-1 flex-col gap-1">
        <Label htmlFor="invite-email">{content.inviteMember}</Label>
        <Input
          id="invite-email"
          type="email"
          value={email}
          placeholder={content.inviteEmailPlaceholder}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <Select
        value={role}
        disabled={busy}
        onValueChange={(value) => setRole(toOrganizationRole(value))}
      >
        <SelectTrigger id="invite-role" className="w-32">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(["owner", "admin", "member"] as const).map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button disabled={busy} onClick={() => submit(false)}>
        {content.actionInvite}
      </Button>
      <Button disabled={busy} variant="outline" onClick={() => submit(true)}>
        {content.actionInviteResend}
      </Button>
    </div>
  );
}

/**
 * 执行一次邀请写：忙碌态 → 官方端点 action → 成功提示/回读，失败透传 procedure 错误。
 *
 * @param context - 忙碌态 setter、回读回调、兜底文案
 * @param action - oRPC action 调用
 * @param message - 成功提示文案
 */
async function runInvitationWrite(
  {
    setBusy,
    onChanged,
    fallback,
  }: {
    setBusy: (busy: boolean) => void;
    onChanged: () => void;
    fallback: ReactNode;
  },
  action: () => Promise<{ ok: boolean; error?: { message?: string } }>,
  message: ReactNode,
) {
  setBusy(true);
  const result = await action();
  setBusy(false);
  if (result.ok) {
    toast.success(message);
    onChanged();
  } else toast.error(result.error?.message ?? fallback);
}

/**
 * 分区卡片外壳（标题 + 内容）。
 *
 * @param props - 标题与内容
 * @returns Card 元素
 */
function SectionCard({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/**
 * 管理端组织邀请区（A-31：发送 / 重发 / 撤销，全走官方端点）。
 *
 * 布局：列表 Card 与「发送邀请」表单 Card 分区；空态不再塞进表格行。
 *
 * @param props - 组织 ID、邀请列表与变更后回读回调
 * @returns 邀请区
 */
export function OrganizationAdminInvitationsSection({
  organizationId,
  invitations,
  onChanged,
}: {
  organizationId: string;
  invitations: OrganizationInvitationItem[];
  onChanged: () => void;
}) {
  const content = useIntlayer("admin-organizations");
  const [busy, setBusy] = useState(false);
  const context = { setBusy, onChanged, fallback: content.msgActionFailed };

  return (
    <div className="flex flex-col gap-4">
      <SectionCard title={content.colInvitations}>
        <InvitationTable
          invitations={invitations}
          busy={busy}
          onResend={(invitation) =>
            void runInvitationWrite(
              context,
              () =>
                adminInviteOrganizationMember({
                  id: organizationId,
                  email: invitation.email,
                  // 重发沿用邀请原角色（owner/admin 邀请不被静默降级成 member）
                  role: toOrganizationRole(invitation.role),
                  resend: true,
                }),
              content.msgInviteResent,
            )
          }
          onCancel={(invitation) =>
            void runInvitationWrite(
              context,
              () =>
                adminCancelOrganizationInvitation({
                  id: organizationId,
                  invitationId: invitation.id,
                }),
              content.msgInvitationCancelled,
            )
          }
        />
      </SectionCard>
      <SectionCard title={content.inviteMember}>
        <InviteForm
          busy={busy}
          onSubmit={(email, role, resend) =>
            void runInvitationWrite(
              context,
              () => adminInviteOrganizationMember({ id: organizationId, email, role, resend }),
              resend ? content.msgInviteResent : content.msgInvited,
            )
          }
        />
      </SectionCard>
    </div>
  );
}
