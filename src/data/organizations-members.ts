/**
 * 组织成员与邀请数据访问层（better-auth organization 插件 member / invitation 表）。
 *
 * 读：插件表直查（drizzle）；写：**一律经官方端点**（A-19/A-31，不自写 member SQL）：
 * `addMember`（官方 system action）、`removeMember`、`updateMemberRole`、
 * `createInvitation`（`resend:true` 即「邀请重发」）、`cancelInvitation`。
 * 跨租户权限经 `runAsOrganizationMember` 桥接（见 organizations-official-api.ts）。
 *
 * @remarks 仅限服务端调用
 */
import "server-only";
import { asc, eq } from "drizzle-orm";

import { db } from "@/db";
import { invitationTable, memberTable } from "@/db/schema/organization-plugin";
import { users } from "@/db/schema/users";
import { displayText } from "@/lib/text";

import {
  orgApi,
  runAsOrganizationMember,
  toOrganizationError,
  type OrganizationActor,
} from "./organizations-official-api";

/** 组织成员 DTO（`id` 为用户 ID，`memberId` 为 member 行 ID——官方改角色用它） */
export interface OrganizationMember {
  /** 用户 ID */
  id: string;
  /** member 行 ID（官方 `updateMemberRole` 的 `memberId`） */
  memberId: string;
  name: string;
  email: string | null;
  role: string;
}

/** 组织邀请 DTO */
export interface OrganizationInvitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date | null;
  createdAt: Date;
}

/**
 * 按邮箱解析用户 ID（管理端「按邮箱加成员 / 指定初始管理员」用；只读）。
 *
 * @param email - 用户邮箱（大小写与首尾空白由官方口径归一）
 * @returns 用户 ID 或 null
 */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1);
  return rows[0]?.id ?? null;
}

/**
 * 组织成员列表（member ⋈ users）。
 *
 * @param organizationId - 组织 ID
 * @returns 成员 DTO 数组
 */
export async function listOrganizationMembers(
  organizationId: string,
): Promise<OrganizationMember[]> {
  const rows = await db
    .select({
      memberId: memberTable.id,
      id: users.id,
      name: users.name,
      email: users.email,
      role: memberTable.role,
    })
    .from(memberTable)
    .innerJoin(users, eq(users.id, memberTable.userId))
    .where(eq(memberTable.organizationId, organizationId))
    .orderBy(asc(memberTable.createdAt));
  return rows.map((row) => ({ ...row, email: row.email ?? null }));
}

/**
 * 组织邀请列表（pending / accepted / rejected / canceled）。
 *
 * @param organizationId - 组织 ID
 * @returns 邀请 DTO 数组
 */
export async function listOrganizationInvitations(
  organizationId: string,
): Promise<OrganizationInvitation[]> {
  const rows = await db
    .select({
      id: invitationTable.id,
      email: invitationTable.email,
      role: invitationTable.role,
      status: invitationTable.status,
      expiresAt: invitationTable.expiresAt,
      createdAt: invitationTable.createdAt,
    })
    .from(invitationTable)
    .where(eq(invitationTable.organizationId, organizationId))
    .orderBy(asc(invitationTable.createdAt));
  return rows;
}

/**
 * 添加组织成员（官方 `addMember`：服务端专用、无会话即可调用）。
 *
 * @param input - 组织 / 目标用户 / 角色
 * @returns 新成员 DTO（回读 member ⋈ users，保证与官方写入形状一致）
 */
export async function addOrganizationMember(input: {
  organizationId: string;
  userId: string;
  role: string;
}): Promise<OrganizationMember> {
  await orgApi.addMember({ body: input });
  const members = await listOrganizationMembers(input.organizationId);
  const member = members.find((row) => row.id === input.userId);
  if (!member) throw toOrganizationError(new Error("Failed to read added member"));
  return member;
}

/**
 * 移除组织成员（官方 `removeMember`，`memberIdOrEmail` 传 member 行 ID）。
 *
 * 官方端点自带「唯一 owner 不可移除」不变量，不在本层重复实现。
 *
 * @param actor - 操作者上下文
 * @param input - 组织 / member 行 ID
 */
export async function removeOrganizationMember(
  actor: OrganizationActor,
  input: { organizationId: string; memberId: string },
): Promise<void> {
  await runAsOrganizationMember(actor, input.organizationId, (credentials) =>
    orgApi.removeMember({
      body: { memberIdOrEmail: input.memberId, organizationId: input.organizationId },
      ...credentials,
    }),
  );
}

/**
 * 修改成员组织内角色（官方 `updateMemberRole`）。
 *
 * @param actor - 操作者上下文
 * @param input - 组织 / member 行 ID / 新角色
 */
export async function updateOrganizationMemberRole(
  actor: OrganizationActor,
  input: { organizationId: string; memberId: string; role: string },
): Promise<void> {
  await runAsOrganizationMember(actor, input.organizationId, (credentials) =>
    orgApi.updateMemberRole({
      body: {
        memberId: input.memberId,
        role: input.role,
        organizationId: input.organizationId,
      },
      ...credentials,
    }),
  );
}

/**
 * 邀请成员 / 重发邀请（官方 `createInvitation`，`resend:true` 复用官方 resend 语义）。
 *
 * @param actor - 操作者上下文
 * @param input - 组织 / 邮箱 / 角色 / 是否重发
 * @returns 邀请 DTO
 */
export async function inviteOrganizationMember(
  actor: OrganizationActor,
  input: { organizationId: string; email: string; role: string; resend: boolean },
): Promise<OrganizationInvitation> {
  const invitation = await runAsOrganizationMember(actor, input.organizationId, (credentials) =>
    orgApi.createInvitation({
      body: {
        email: input.email,
        role: input.role,
        organizationId: input.organizationId,
        resend: input.resend,
      },
      ...credentials,
    }),
  );
  if (!invitation) throw toOrganizationError(new Error("Failed to create invitation"));
  return {
    id: invitation.id,
    email: invitation.email,
    role: displayText(invitation.role),
    status: invitation.status,
    expiresAt: invitation.expiresAt ? new Date(invitation.expiresAt) : null,
    createdAt: new Date(invitation.createdAt),
  };
}

/**
 * 撤销邀请（官方 `cancelInvitation`）。
 *
 * @param actor - 操作者上下文
 * @param input - 组织 / 邀请 ID
 */
export async function cancelOrganizationInvitation(
  actor: OrganizationActor,
  input: { organizationId: string; invitationId: string },
): Promise<void> {
  await runAsOrganizationMember(actor, input.organizationId, (credentials) =>
    orgApi.cancelInvitation({
      body: { invitationId: input.invitationId },
      ...credentials,
    }),
  );
}
