"use client";

import { useState, type ReactNode } from "react";

import { Plus, Trash2 } from "lucide-react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminAddOrganizationMember,
  adminRemoveOrganizationMember,
  adminUpdateOrganizationMemberRole,
  type OrganizationMemberItem,
} from "@/actions/organizations";
import { ConfirmDialog } from "@/components/admin/list-layout";
import EmptyState from "@/components/semantic/EmptyState";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { asEnum } from "@/db/rows";

/** 组织内可指派角色（与契约 organizationRoleSchema 一致） */
const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrganizationRole = (typeof ORG_ROLES)[number];

/** 新增表单的默认角色（Radix Select 不接受空字符串 value） */
const DEFAULT_ROLE: OrganizationRole = "member";

/**
 * 把任意下拉值 / 官方 role 字符串收敛为契约角色（契约外回落默认，不提交脏值）。
 *
 * @param value - Select 回传值或邀请行角色
 * @returns 契约角色
 */
export function toOrganizationRole(value: string): OrganizationRole {
  return asEnum(value, ORG_ROLES, DEFAULT_ROLE);
}

/**
 * 角色下拉（行内改角色与新增表单共用）。
 *
 * @param props - 当前角色、变更回调、可选 id 与禁用态
 * @returns Select 元素
 */
function RoleSelect({
  role,
  onChange,
  id,
  disabled,
}: {
  role: string;
  onChange: (role: OrganizationRole) => void;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      value={role}
      disabled={disabled}
      onValueChange={(value) => onChange(toOrganizationRole(value))}
    >
      <SelectTrigger id={id} className="w-32" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ORG_ROLES.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * 成员头像占位（官方成员投影不含头像 URL，按名称首字生成 Fallback）。
 *
 * @param name - 成员显示名
 * @returns 头像元素
 */
function MemberAvatar({ name }: { name: string }) {
  return (
    <Avatar size="sm" aria-hidden="true">
      <AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

/**
 * 成员行（头像 / 邮箱 / 角色 / 移除确认）。
 *
 * @param props - 成员、忙碌态与写回调
 * @returns 表格行
 */
function MemberRow({
  member,
  busy,
  onRoleChange,
  onRemove,
}: {
  member: OrganizationMemberItem;
  busy: boolean;
  onRoleChange: (member: OrganizationMemberItem, role: OrganizationRole) => void;
  onRemove: (member: OrganizationMemberItem) => void;
}) {
  const content = useIntlayer("admin-organizations");
  const [confirming, setConfirming] = useState(false);
  return (
    <TableRow data-testid="admin-member-row">
      <TableCell>
        <div className="flex items-center gap-2">
          <MemberAvatar name={member.name} />
          <span className="font-medium">{member.name}</span>
        </div>
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{member.email ?? "-"}</TableCell>
      <TableCell>
        <RoleSelect
          disabled={busy}
          role={member.role}
          onChange={(role) => onRoleChange(member, role)}
        />
      </TableCell>
      <TableCell className="text-right">
        <Button disabled={busy} variant="ghost" size="sm" onClick={() => setConfirming(true)}>
          <Trash2 className="size-4" aria-hidden="true" />
          {content.actionRemove}
        </Button>
        <ConfirmDialog
          open={confirming}
          title={content.confirmRemoveTitle}
          description={content.confirmRemoveDesc}
          confirmLabel={content.actionRemove}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onRemove(member);
          }}
        />
      </TableCell>
    </TableRow>
  );
}

/**
 * 成员表格（纯渲染：写回调由父区持有，busy 单一来源）。
 *
 * 移除为破坏性操作，经 ConfirmDialog 二次确认后回调父区执行。
 *
 * @param props - 成员、忙碌态与两个写回调
 * @returns 表格元素
 */
function MemberTable({
  members,
  busy,
  onRoleChange,
  onRemove,
}: {
  members: OrganizationMemberItem[];
  busy: boolean;
  onRoleChange: (member: OrganizationMemberItem, role: OrganizationRole) => void;
  onRemove: (member: OrganizationMemberItem) => void;
}) {
  const content = useIntlayer("admin-organizations");
  if (members.length === 0) {
    return (
      <EmptyState
        type="empty"
        fullscreen={false}
        title={content.membersEmpty}
        description={content.membersEmptyHint}
      />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{content.colUser}</TableHead>
          <TableHead>{content.colEmail}</TableHead>
          <TableHead>{content.colRole}</TableHead>
          <TableHead className="text-right">{content.colActions}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {members.map((member) => (
          <MemberRow
            key={member.memberId}
            member={member}
            busy={busy}
            onRoleChange={onRoleChange}
            onRemove={onRemove}
          />
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * 添加成员表单（邮箱/角色为本地状态；提交即清空邮箱，角色保留便于连续添加）。
 *
 * @param props - 忙碌态与提交回调
 * @returns 表单
 */
function AddMemberForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (email: string, role: OrganizationRole) => void;
}) {
  const content = useIntlayer("admin-organizations");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrganizationRole>(DEFAULT_ROLE);

  const handleSubmit = () => {
    const value = email.trim();
    if (!value) {
      toast.error(content.emailRequired);
      return;
    }
    setEmail("");
    onSubmit(value, role);
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex min-w-52 flex-1 flex-col gap-1">
        <Label htmlFor="member-email">{content.colEmail}</Label>
        <Input
          id="member-email"
          type="email"
          value={email}
          placeholder={content.memberEmailPlaceholder}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <RoleSelect role={role} id="member-role" disabled={busy} onChange={setRole} />
      <Button disabled={busy} onClick={handleSubmit}>
        <Plus className="size-4" aria-hidden="true" />
        {content.actionAdd}
      </Button>
    </div>
  );
}

/**
 * 执行一次成员写：忙碌态 → 官方端点 action → 成功提示/回读，失败透传 procedure 错误。
 *
 * @param context - 忙碌态 setter、回读回调与兜底文案
 * @param action - oRPC action 调用
 * @param message - 成功提示文案
 */
async function runMemberWrite(
  {
    setBusy,
    onChanged,
    fallback,
  }: { setBusy: (busy: boolean) => void; onChanged: () => void; fallback: ReactNode },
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
 * 管理端组织成员区（A-19）。
 *
 * 三个写全部经 oRPC `organizations.member*` → better-auth 官方 `addMember` /
 * `removeMember` / `updateMemberRole`；本区只做表单、提示与回读触发，不触碰数据
 * 访问，也不本地乐观改成员表（成功一律 `onChanged` 让上层回读）。
 *
 * @param props - 组织 ID、成员列表与变更后回读回调
 * @returns 成员区
 */
export function OrganizationAdminMembersSection({
  organizationId,
  members,
  onChanged,
}: {
  organizationId: string;
  members: OrganizationMemberItem[];
  onChanged: () => void;
}) {
  const content = useIntlayer("admin-organizations");
  const [busy, setBusy] = useState(false);
  const context = { setBusy, onChanged, fallback: content.msgActionFailed };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{content.colMembers}</CardTitle>
        </CardHeader>
        <CardContent>
          <MemberTable
            members={members}
            busy={busy}
            onRoleChange={(member, role) =>
              void runMemberWrite(
                context,
                () =>
                  adminUpdateOrganizationMemberRole({
                    id: organizationId,
                    memberId: member.memberId,
                    role,
                  }),
                content.msgRoleUpdated,
              )
            }
            onRemove={(member) =>
              void runMemberWrite(
                context,
                () =>
                  adminRemoveOrganizationMember({
                    id: organizationId,
                    memberId: member.memberId,
                  }),
                content.msgMemberRemoved,
              )
            }
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{content.addMember}</CardTitle>
        </CardHeader>
        <CardContent>
          <AddMemberForm
            busy={busy}
            onSubmit={(email, role) =>
              void runMemberWrite(
                context,
                () => adminAddOrganizationMember({ id: organizationId, email, role }),
                content.msgMemberAdded,
              )
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
