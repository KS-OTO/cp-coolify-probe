/**
 * 管理员组织管理 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/organizations.ts：鉴权（authMiddleware）、
 * 权限（requirePermission）、校验（contract input schema）、审计
 * （auditWriteMiddleware）与保护语义（子组织存在 CONFLICT、父组织/目标/用户
 * 不存在 NOT_FOUND、官方端点错误码 → oRPC 错误）全部由 procedure 中间件链接管，
 * 本文件只做：
 *
 * - 入参透传 / 形状映射（UI 旧入参 (id, input) → 契约 { id, ...input }）
 * - ORPCError → ActionResult 错误码映射
 * - 少量 UI 组合逻辑（adminListOrganizations：契约 tree 嵌套树 → 页面
 *   buildOrgTree 消费的扁平 OrgItem[]，键名 id/name/description/parentId/
 *   memberCount/createdAt 与页面类型对齐，勿改名）
 *
 * 组织/成员/邀请的写一律经 better-auth 官方端点（A-02/A-19），本层不含任何
 * 数据访问；管理端组织详情（A-31）复用 organizations.member* / invite* /
 * invitations / invitationCancel 五组 procedure。
 *
 * 错误映射表：UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / BAD_REQUEST /
 * RATE_LIMITED 原样透传，其余 ORPCError 归一 INTERNAL_ERROR。
 */
"use server";

import { serverClient } from "@/lib/api/orpc.server";
import { contractInput } from "@/lib/contract/input";

import { toActionResult, type ActionResult } from "./action-result";

/** 页面消费的扁平组织项（对齐 admin/organizations/page.tsx 的 OrgItem） */
interface FlatOrgItem {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  memberCount: number;
  createdAt: string;
}

/** 契约组织树节点（organizationTreeNodeSchema 输出形状） */
interface OrgNode {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  memberCount: number;
  createdAt: string;
  children: OrgNode[];
}

/** 契约组织成员（organizationMemberSchema 输出形状） */
export interface OrganizationMemberItem {
  /** 用户 ID */
  id: string;
  /** member 行 ID（改角色 / 移除用它） */
  memberId: string;
  name: string;
  email: string | null;
  role: string;
}

/** 契约组织邀请（organizationInvitationSchema 输出形状） */
export interface OrganizationInvitationItem {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
}

/** 契约组织成员入参（memberAdd / memberRemove / memberRole 共用键） */
type MemberAddInput = Parameters<typeof serverClient.organizations.memberAdd>[0];
type MemberRemoveInput = Parameters<typeof serverClient.organizations.memberRemove>[0];
type MemberRoleInput = Parameters<typeof serverClient.organizations.memberRole>[0];
type InviteInput = Parameters<typeof serverClient.organizations.invite>[0];
type InvitationCancelInput = Parameters<typeof serverClient.organizations.invitationCancel>[0];

/** 契约组织树节点 → 扁平组织项（前序遍历保持契约树序，与 DAL createdAt 排序兼容） */
function flattenOrgNodes(nodes: readonly OrgNode[], out: FlatOrgItem[] = []): FlatOrgItem[] {
  for (const node of nodes) {
    out.push({
      id: node.id,
      name: node.name,
      description: node.description,
      parentId: node.parentId,
      memberCount: node.memberCount,
      createdAt: node.createdAt,
    });
    flattenOrgNodes(node.children, out);
  }
  return out;
}

/**
 * 管理员获取组织列表（组合壳：serverClient.organizations.tree → 展平）。
 *
 * procedure 的 organizations.tree 回契约嵌套树（含成员统计归一），管理端
 * 页面按扁平 OrgItem[] 自建树/父级选项，此处展平回页面消费形状。
 */
export async function adminListOrganizations(): Promise<ActionResult> {
  try {
    // 契约类型标注（organizationTreeNodeSchema 的 z.ZodType 注解）将 children 声明为
    // unknown[]——实际输出为递归节点，边界处收敛一次
    const tree = contractInput<OrgNode[]>(await serverClient.organizations.tree());
    return { ok: true, data: flattenOrgNodes(tree) };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员新建组织（薄壳：serverClient.organizations.create，入参透传）。
 *
 * procedure 走官方 `createOrganization` system action：操作者自动成为 owner
 * 成员（A-02），可选 initialAdminEmail 追加一名 admin；父组织存在性校验、
 * 审计落库均由 procedure 接管。
 *
 * @param input - 组织名/描述/父组织 ID/初始管理员邮箱（契约 organizationCreateInputSchema 校验）
 */
export async function adminCreateOrganization(input: unknown): Promise<ActionResult> {
  try {
    // 入参透传（契约校验接管；parentId 空串已由 UI 归一为 undefined）
    const org = await serverClient.organizations.create(
      contractInput<Parameters<typeof serverClient.organizations.create>[0]>(input),
    );
    return { ok: true, data: org };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 管理员编辑组织（薄壳：serverClient.organizations.update）。
 *
 * UI 旧入参 (id, input) → 契约 { id, ...input }；组织不存在 NOT_FOUND、
 * 官方 updateOrganization 调用与审计均由 procedure 接管。
 *
 * @param id - 组织 ID
 * @param input - 组织名/描述/父组织 ID（契约 organizationUpdateInputSchema 校验；
 *   `parentId: null` 提升为顶层）
 */
export async function adminUpdateOrganization(id: string, input: unknown): Promise<ActionResult> {
  try {
    const org = await serverClient.organizations.update({
      id,
      ...contractInput<{
        name?: string;
        description?: string;
        parentId?: string | null;
      }>(input),
    });
    return { ok: true, data: org };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/**
 * 管理员删除组织（薄壳：serverClient.organizations.delete）。
 *
 * 官方 deleteOrganization 级联清理成员/邀请并清理会话 active org（A-19）；
 * 存在子组织时 CONFLICT、目标不存在 NOT_FOUND 与审计均由 procedure 接管。
 *
 * @param id - 组织 ID
 */
export async function adminDeleteOrganization(id: string): Promise<ActionResult> {
  try {
    await serverClient.organizations.delete({ id });
    return { ok: true, data: { id } };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}

/**
 * 管理员获取组织成员列表（薄壳：serverClient.organizations.members）。
 *
 * @param id - 组织 ID
 */
export async function adminListOrganizationMembers(
  id: string,
): Promise<ActionResult<OrganizationMemberItem[]>> {
  try {
    const members = await serverClient.organizations.members({ id });
    return { ok: true, data: members };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员添加组织成员（薄壳：serverClient.organizations.memberAdd）。
 *
 * 官方 `addMember`（服务端 system action）写 member 行，不自写 SQL。
 *
 * @param input - 组织 ID + 已注册用户邮箱 + 角色
 */
export async function adminAddOrganizationMember(input: MemberAddInput): Promise<ActionResult> {
  try {
    const member = await serverClient.organizations.memberAdd(input);
    return { ok: true, data: member };
  } catch (e) {
    return toActionResult(e, "添加成员失败");
  }
}

/**
 * 管理员移除组织成员（薄壳：serverClient.organizations.memberRemove）。
 *
 * @param input - 组织 ID + member 行 ID
 */
export async function adminRemoveOrganizationMember(
  input: MemberRemoveInput,
): Promise<ActionResult> {
  try {
    await serverClient.organizations.memberRemove(input);
    return { ok: true, data: { id: input.memberId } };
  } catch (e) {
    return toActionResult(e, "移除成员失败");
  }
}

/**
 * 管理员修改成员组织内角色（薄壳：serverClient.organizations.memberRole）。
 *
 * @param input - 组织 ID + member 行 ID + 新角色
 */
export async function adminUpdateOrganizationMemberRole(
  input: MemberRoleInput,
): Promise<ActionResult> {
  try {
    const data = await serverClient.organizations.memberRole(input);
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "修改角色失败");
  }
}

/**
 * 管理员获取组织邀请列表（薄壳：serverClient.organizations.invitations）。
 *
 * @param id - 组织 ID
 */
export async function adminListOrganizationInvitations(
  id: string,
): Promise<ActionResult<OrganizationInvitationItem[]>> {
  try {
    const invitations = await serverClient.organizations.invitations({ id });
    return { ok: true, data: invitations };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员邀请成员 / 重发邀请（薄壳：serverClient.organizations.invite）。
 *
 * `resend: true` 命中官方 createInvitation 的 resend 语义（A-31 邀请重发）。
 *
 * @param input - 组织 ID + 邮箱 + 角色 + 是否重发
 */
export async function adminInviteOrganizationMember(input: InviteInput): Promise<ActionResult> {
  try {
    const invitation = await serverClient.organizations.invite(input);
    return { ok: true, data: invitation };
  } catch (e) {
    return toActionResult(e, "邀请失败");
  }
}

/**
 * 管理员撤销邀请（薄壳：serverClient.organizations.invitationCancel）。
 *
 * @param input - 组织 ID + 邀请 ID
 */
export async function adminCancelOrganizationInvitation(
  input: InvitationCancelInput,
): Promise<ActionResult> {
  try {
    await serverClient.organizations.invitationCancel(input);
    return { ok: true, data: { id: input.invitationId } };
  } catch (e) {
    return toActionResult(e, "撤销邀请失败");
  }
}
