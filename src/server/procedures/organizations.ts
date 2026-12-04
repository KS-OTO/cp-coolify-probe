/**
 * Organizations oRPC Procedure 实现（契约 §7.2.3）。
 *
 * 模式：`impl = implement(organizationsContract).$context<Context>()`（router 基座，无中间件）+ `proc = proc.use(authMiddleware).use(auditWriteMiddleware)`（叶子基座，#128）
 * 返回的 implementer 中，每个 contract procedure 键是 ProcedureImplementer，
 * 可 `.use(requirePermission(...)).handler(...)` 链式实现。
 *
 * 写路径全部经官方 better-auth 端点（A-02 / A-19）：procedure 只做「权限点 +
 * 存在性校验 + 官方错误 → oRPC 错误码映射」，组织/成员/邀请的数据形状由
 * `src/data/organizations.ts` 与插件保持一致，不自写 SQL。
 *
 * @remarks DAL 一律 `await import("@/data/organizations")`：本文件在 router 装配期
 * 即被静态引入，而 DAL 静态依赖 `@/lib/auth`（顶层 await 构建实例）与 `@/db`；
 * 与 users/roles/api-keys 等同目录 procedure 保持同一延迟加载约定（非运行时选择路径，
 * 属既有工程约定，改动会触发实例构建顺序问题）。
 */
import { implement } from "@orpc/server";

import type { Context } from "@/server/context";
import { organizationsContract } from "@/server/contracts/organizations";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** 组织写操作的操作者上下文（官方端点按会话校验组织权限） */
type OrgActor = { userId: string; headers: Headers };

/** 组织行 → 契约详情输出（Date → ISO 字符串；memberCount 空值收敛） */
function toOrganizationDetail(org: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  memberCount: number | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    description: org.description,
    parentId: org.parentId,
    memberCount: org.memberCount ?? 0,
    createdAt: org.createdAt.toISOString(),
    updatedAt: org.updatedAt.toISOString(),
  };
}

/** 邀请行 → 契约输出（Date → ISO 字符串） */
function toInvitationOutput(invitation: {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt ? invitation.expiresAt.toISOString() : null,
    createdAt: invitation.createdAt.toISOString(),
  };
}

/** 父链遍历上限：数据损坏成环（如 A→B→A）时保证不死循环 */
const MAX_PARENT_CHAIN = 50;

/**
 * 校验组织移动目标合法：父组织存在，且不在自身后代链上（防环）。
 *
 * 从目标父组织沿 `parentId` 向上走，命中当前组织即说明目标是自己的后代；
 * 父链超过 {@link MAX_PARENT_CHAIN} 视为数据损坏，同样拒绝。
 * 错误文案不暴露组织层级结构。
 */
async function assertMoveTargetValid(
  orgId: string,
  parentId: string,
  getOrganizationById: (id: string) => Promise<{ id: string; parentId: string | null } | null>,
): Promise<void> {
  const parent = await getOrganizationById(parentId);
  if (!parent) {
    throw new errorFactories.NOT_FOUND({ message: "父组织不存在" });
  }
  let cursor: string | null = parentId;
  for (let depth = 0; cursor !== null && depth < MAX_PARENT_CHAIN; depth += 1) {
    if (cursor === orgId) {
      throw new errorFactories.CONFLICT({ message: "上级组织选择无效，请重新选择" });
    }
    const node = await getOrganizationById(cursor);
    if (!node) break;
    cursor = node.parentId;
  }
  if (cursor !== null) {
    throw new errorFactories.CONFLICT({ message: "上级组织选择无效，请重新选择" });
  }
}

/** 组织树节点（契约 organizationTreeNodeSchema：无 updatedAt，children 递归） */
type OrganizationTreeNode = {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  memberCount: number;
  createdAt: string;
  children: OrganizationTreeNode[];
};

/** APIError 的宽松形状（better-auth 直调抛出，字段为可选） */
interface LooseApiError {
  status?: unknown;
  message?: unknown;
  body?: { code?: unknown; message?: unknown };
}

/** 取字符串值（非字符串/空串回退 fallback） */
function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

/**
 * APIError → 归类输入（status / message / 大写 haystack）。
 *
 * @param error - 捕获的异常
 * @returns status（无则 0）、对外消息、错误码+消息的大写拼接
 */
function readApiError(error: unknown): { status: number; message: string; haystack: string } {
  const source = (error ?? {}) as LooseApiError;
  const message = text(source.body?.message, text(source.message, "操作失败"));
  return {
    status: Number(source.status ?? 0),
    message,
    haystack: `${text(source.body?.code, "")} ${message}`.toUpperCase(),
  };
}

/** 官方错误码子串命中后可归类的 oRPC 错误键 */
type OrgErrorKind = "CONFLICT" | "NOT_FOUND" | "FORBIDDEN";

/** 官方错误码子串 → oRPC 错误归类（顺序即优先级） */
const ORG_ERROR_RULES: readonly { readonly needle: string; readonly kind: OrgErrorKind }[] = [
  // 可预期业务冲突：slug 已存在、已是成员、最后 owner 保护
  { needle: "ALREADY_EXISTS", kind: "CONFLICT" },
  { needle: "ALREADY_A_MEMBER", kind: "CONFLICT" },
  // 官方 USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION（契约 :381：未 resend → 409）
  { needle: "ALREADY_INVITED", kind: "CONFLICT" },
  { needle: "ONLY_OWNER", kind: "CONFLICT" },
  // 资源不存在：组织 / 成员 / 邀请 / 用户 / 无激活组织
  { needle: "MEMBER_NOT_FOUND", kind: "NOT_FOUND" },
  { needle: "NO_ACTIVE_ORGANIZATION", kind: "NOT_FOUND" },
  { needle: "NOT_FOUND", kind: "NOT_FOUND" },
  // 组织 RBAC 或会话不足（含 impersonation 通道被拒）
  { needle: "NOT_ALLOWED", kind: "FORBIDDEN" },
];

/**
 * 官方 organization/admin 端点错误 → oRPC 错误。
 *
 * better-auth 服务端直调抛 APIError（`status` + `body.code/message`），错误码是组织
 * 插件的稳定契约（ORGANIZATION_ERROR_CODES / BASE_ERROR_CODES）：先按错误码子串归类
 * （`ORG_ERROR_RULES`），再按 HTTP status 兜底，其余一律 BAD_REQUEST。
 *
 * @param error - 捕获的异常
 * @returns 待抛出的 ORPCError
 */
function toOrgOrpcError(error: unknown) {
  const { status, message, haystack } = readApiError(error);
  const rule = ORG_ERROR_RULES.find((item) => haystack.includes(item.needle));
  if (rule) return new errorFactories[rule.kind]({ message });
  if (status === 401 || status === 403) return new errorFactories.FORBIDDEN({ message });
  return new errorFactories.BAD_REQUEST({ message });
}

/** Organizations 契约实现基座（注入 context + 认证中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(organizationsContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * Organizations 契约实现（各 procedure 按权限点叠加中间件）。
 */
export const organizations = impl.router({
  tree: proc.tree.use(requirePermission()).handler(async () => {
    const { listOrganizations } = await import("@/data/organizations");
    const orgs = await listOrganizations();

    // 先建节点表，再按 parentId 挂接子节点；孤儿（父组织缺失）归入顶层。
    const nodes = new Map<string, OrganizationTreeNode>(
      orgs.map((org) => [
        org.id,
        {
          id: org.id,
          name: org.name,
          description: org.description,
          parentId: org.parentId,
          memberCount: org.memberCount ?? 0,
          createdAt: org.createdAt.toISOString(),
          children: [],
        },
      ]),
    );

    const roots: OrganizationTreeNode[] = [];
    for (const org of orgs) {
      const node = nodes.get(org.id)!;
      if (org.parentId && nodes.has(org.parentId)) {
        nodes.get(org.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }),

  get: proc.get.use(requirePermission()).handler(async ({ input }) => {
    const { getOrganizationById } = await import("@/data/organizations");
    const org = await getOrganizationById(input.id);
    assertOrganizationExists(org);
    return toOrganizationDetail(org);
  }),

  create: proc.create.use(requirePermission()).handler(async ({ input, context }) => {
    const [{ createOrganization, getOrganizationById }, { findUserIdByEmail }] = await Promise.all([
      import("@/data/organizations"),
      import("@/data/organizations-members"),
    ]);
    if (input.parentId) {
      const parent = await getOrganizationById(input.parentId);
      if (!parent) {
        throw new errorFactories.NOT_FOUND({ message: "父组织不存在" });
      }
    }
    // 可选「指定初始管理员」（裁决 9.1-2）：按邮箱解析用户 ID，未注册即拒绝
    let initialAdminUserId: string | undefined;
    if (input.initialAdminEmail) {
      const found = await findUserIdByEmail(input.initialAdminEmail);
      if (!found) {
        throw new errorFactories.NOT_FOUND({ message: "初始管理员用户不存在（需已注册）" });
      }
      initialAdminUserId = found;
    }
    const created = await createOrganization(actorOf(context), {
      name: input.name,
      description: input.description,
      parentId: input.parentId,
      initialAdminUserId,
    }).catch((error: unknown) => {
      throw toOrgOrpcError(error);
    });
    return toOrganizationDetail(created);
  }),

  update: proc.update.use(requirePermission()).handler(async ({ input, context }) => {
    const { getOrganizationById, updateOrganization } = await import("@/data/organizations");
    const existing = await getOrganizationById(input.id);
    if (!existing) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    if (
      input.name === undefined &&
      input.description === undefined &&
      input.parentId === undefined
    ) {
      return toOrganizationDetail(existing);
    }
    if (input.parentId) {
      await assertMoveTargetValid(input.id, input.parentId, getOrganizationById);
    }
    try {
      const updated = await updateOrganization(actorOf(context), input.id, {
        name: input.name,
        description: input.description,
        parentId: input.parentId,
      });
      return toOrganizationDetail(updated);
    } catch (error) {
      throw toOrgOrpcError(error);
    }
  }),

  delete: proc.delete.use(requirePermission()).handler(async ({ input, context }) => {
    const { deleteOrganization, getOrganizationById, listOrganizations } =
      await import("@/data/organizations");
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    // 仅剩「所有者」时允许删除：唯一成员即创建者，owner 随组织一并清理。
    // `memberCount > 1` 说明仍有非所有者成员，要求先转移（避免成员失去归属）。
    if (org.memberCount > 1) {
      throw new errorFactories.CONFLICT({
        message: "组织仍有非所有者成员，请先转移成员后再删除",
      });
    }
    const allOrgs = await listOrganizations();
    if (allOrgs.some((child) => child.parentId === input.id)) {
      throw new errorFactories.CONFLICT({ message: "存在子组织，请先转移子组织后再删除" });
    }
    try {
      await deleteOrganization(actorOf(context), input.id);
    } catch (error) {
      throw toOrgOrpcError(error);
    }
  }),

  members: proc.members.use(requirePermission()).handler(async ({ input }) => {
    const [{ getOrganizationById }, { listOrganizationMembers }] = await Promise.all([
      import("@/data/organizations"),
      import("@/data/organizations-members"),
    ]);
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    return listOrganizationMembers(input.id);
  }),

  memberAdd: proc.memberAdd.use(requirePermission()).handler(async ({ input }) => {
    const [{ getOrganizationById }, { addOrganizationMember, findUserIdByEmail }] =
      await Promise.all([import("@/data/organizations"), import("@/data/organizations-members")]);
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    const userId = await findUserIdByEmail(input.email);
    if (!userId) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在（需已注册；未注册请用邀请）" });
    }
    try {
      return await addOrganizationMember({
        organizationId: input.id,
        userId,
        role: input.role,
      });
    } catch (error) {
      throw toOrgOrpcError(error);
    }
  }),

  memberRemove: proc.memberRemove.use(requirePermission()).handler(async ({ input, context }) => {
    const [{ getOrganizationById }, { removeOrganizationMember }] = await Promise.all([
      import("@/data/organizations"),
      import("@/data/organizations-members"),
    ]);
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    try {
      await removeOrganizationMember(actorOf(context), {
        organizationId: input.id,
        memberId: input.memberId,
      });
    } catch (error) {
      throw toOrgOrpcError(error);
    }
  }),

  memberRole: proc.memberRole.use(requirePermission()).handler(async ({ input, context }) => {
    const [{ getOrganizationById }, { updateOrganizationMemberRole }] = await Promise.all([
      import("@/data/organizations"),
      import("@/data/organizations-members"),
    ]);
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    try {
      await updateOrganizationMemberRole(actorOf(context), {
        organizationId: input.id,
        memberId: input.memberId,
        role: input.role,
      });
    } catch (error) {
      throw toOrgOrpcError(error);
    }
    return { id: input.memberId };
  }),

  invitations: proc.invitations.use(requirePermission()).handler(async ({ input }) => {
    const [{ getOrganizationById }, { listOrganizationInvitations }] = await Promise.all([
      import("@/data/organizations"),
      import("@/data/organizations-members"),
    ]);
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    return (await listOrganizationInvitations(input.id)).map(toInvitationOutput);
  }),

  invite: proc.invite.use(requirePermission()).handler(async ({ input, context }) => {
    const [{ getOrganizationById }, { inviteOrganizationMember }] = await Promise.all([
      import("@/data/organizations"),
      import("@/data/organizations-members"),
    ]);
    const org = await getOrganizationById(input.id);
    if (!org) {
      throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
    }
    try {
      const invitation = await inviteOrganizationMember(actorOf(context), {
        organizationId: input.id,
        email: input.email,
        role: input.role,
        resend: input.resend ?? false,
      });
      return toInvitationOutput(invitation);
    } catch (error) {
      throw toOrgOrpcError(error);
    }
  }),

  invitationCancel: proc.invitationCancel
    .use(requirePermission())
    .handler(async ({ input, context }) => {
      const [{ getOrganizationById }, { cancelOrganizationInvitation }] = await Promise.all([
        import("@/data/organizations"),
        import("@/data/organizations-members"),
      ]);
      const org = await getOrganizationById(input.id);
      assertOrganizationExists(org);
      try {
        await cancelOrganizationInvitation(actorOf(context), {
          organizationId: input.id,
          invitationId: input.invitationId,
        });
      } catch (error) {
        throw toOrgOrpcError(error);
      }
    }),
});

/** 组织不存在时统一 404。 */
function assertOrganizationExists(org: unknown): asserts org is object {
  if (!org) throw new errorFactories.NOT_FOUND({ message: "组织不存在" });
}

/**
 * 从 oRPC 上下文构造官方端点所需的调用凭据。
 *
 * `context.user` 由 authMiddleware + requirePermission 保证存在（DB 实时复核），
 * 与同文件 tree 装配一致使用非空断言；缺失属装配错误，由中间件先行 401。
 *
 * @param context - oRPC 上下文
 * @returns 操作者上下文
 */
function actorOf(context: Context): OrgActor {
  return { userId: context.user!.id, headers: new Headers(context.headers) };
}
