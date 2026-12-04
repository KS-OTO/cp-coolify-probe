/**
 * 组织官方端点网关（better-auth 1.7 organization/admin 端点的唯一断言点）。
 *
 * 存在理由（A-02 / A-19 / W0 裁决）：
 * - 本项目的 auth 实例经 `buildAuthOptions` 动态装配插件（`src/lib/auth/index.ts`），
 *   插件端点不进入 `auth.api` 的静态推导结果——与 `src/actions/users.ts` 对
 *   `setUserPassword` 的处理同口径：在这里断言一次，业务代码不再各处 cast。
 * - 官方 organization 端点中，只有 `create`（system action：无 session + `body.userId`）
 *   与 `addMember`（无 session、不校验组织权限）可无会话调用；`update/delete/
 *   list-members/remove-member/update-member-role/invite-member/cancel-invitation`
 *   一律要求「调用者本人是该组织成员且具备组织权限」。平台 RBAC 与组织 RBAC 互不
 *   相通（审计 §5.2），故跨租户写经 `runAsOrganizationMember` 桥接。
 *
 * @remarks 仅限服务端调用
 */
import "server-only";
import { and, asc, eq } from "drizzle-orm";

import { db } from "@/db";
import { memberTable } from "@/db/schema/organization-plugin";
import { auth } from "@/lib/auth";

/** 官方 organization 行（metadata 双态见 `organizations.ts#parseMetadata`） */
export interface OfficialOrganization {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string;
  parentId?: string | null;
}

/** 官方 invitation 行 */
export interface OfficialInvitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt?: Date | string | null;
  createdAt: Date | string;
}

/** 管理端操作者上下文（会话请求头用于官方端点的组织权限校验） */
export interface OrganizationActor {
  /** 操作者用户 ID（官方 system action 的 owner 归属；裁决 9.1-2） */
  userId: string;
  /** 操作者请求头（含会话 Cookie） */
  headers: Headers;
}

/** 官方端点调用的会话凭据（操作者请求头 + 可选的一次性模拟会话注入） */
export interface OrganizationCallCredentials {
  headers: Headers;
  /**
   * `getSessionFromCtx` 首行 `if (ctx.context.session) return ctx.context.session`
   * 是 better-call 官方服务端通道。1.7.14 核心**不**解析 `Authorization: Bearer`
   * 会话令牌（bearer 只被 api-key 插件消费），且 sessionToken cookie 为签名 cookie，
   * 故一次性模拟会话只能经此注入，不落任何 HTTP 通道。
   */
  context?: { session: unknown };
}

/** 本流使用的官方 organization/admin 端点形状（1.7.14 实测签名） */
export interface OfficialOrganizationApi {
  createOrganization: (input: {
    body: {
      name: string;
      slug: string;
      /** system action 归属用户（官方：与 session headers 互斥，有会话时被忽略） */
      userId: string;
      parentId?: string;
      metadata?: Record<string, unknown>;
    };
  }) => Promise<OfficialOrganization | null>;
  updateOrganization: (
    input: {
      body: {
        organizationId: string;
        data: { name?: string; parentId?: string | null; metadata?: Record<string, unknown> };
      };
    } & OrganizationCallCredentials,
  ) => Promise<OfficialOrganization | null>;
  deleteOrganization: (
    input: { body: { organizationId: string } } & OrganizationCallCredentials,
  ) => Promise<OfficialOrganization | null>;
  addMember: (
    input: {
      body: { userId: string; role: string; organizationId: string };
    } & Partial<OrganizationCallCredentials>,
  ) => Promise<unknown>;
  removeMember: (
    input: {
      body: { memberIdOrEmail: string; organizationId: string };
    } & OrganizationCallCredentials,
  ) => Promise<unknown>;
  updateMemberRole: (
    input: {
      body: { memberId: string; role: string; organizationId: string };
    } & OrganizationCallCredentials,
  ) => Promise<unknown>;
  createInvitation: (
    input: {
      body: { email: string; role: string; organizationId: string; resend?: boolean };
    } & OrganizationCallCredentials,
  ) => Promise<OfficialInvitation | null>;
  cancelInvitation: (
    input: { body: { invitationId: string } } & OrganizationCallCredentials,
  ) => Promise<unknown>;
  impersonateUser: (input: {
    body: { userId: string };
    headers: Headers;
  }) => Promise<{ session: { token: string }; user: { id: string } }>;
  revokeUserSession: (input: {
    body: { sessionToken: string };
    headers: Headers;
  }) => Promise<unknown>;
}

/** 官方端点调用面（唯一断言点） */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- better-auth organization 端点未导出类型，官方 API 面在此单点收窄
export const orgApi = auth.api as unknown as OfficialOrganizationApi;

/** 官方端点错误 → 可读消息（组织名冲突等语义由调用方分类） */
function apiErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Organization operation failed";
}

/**
 * 官方 organization/member/invitation 端点错误 → 语义化错误。
 *
 * @param error - 捕获的异常
 * @returns 带 message 的包装错误（`cause` 保留原始 APIError 供上层分类）
 */
export function toOrganizationError(error: unknown): Error {
  const wrapped = new Error(apiErrorMessage(error));
  wrapped.cause = error;
  return wrapped;
}

/**
 * 操作者是否为该组织成员（只读；决定官方端点可直接用其会话调用）。
 *
 * @param organizationId - 组织 ID
 * @param userId - 操作者用户 ID
 * @returns 是否成员
 */
export async function isOrganizationMember(
  organizationId: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: memberTable.id })
    .from(memberTable)
    .where(and(eq(memberTable.organizationId, organizationId), eq(memberTable.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * 选择一次性模拟（impersonation）目标成员（只读）。
 *
 * 优先 owner（官方 `deleteOrganization` 仅 owner 具备 `organization:delete`），
 * 其次 admin，最后最早加入的任意成员；无成员时返回 null（走 system action 兜底）。
 *
 * @param organizationId - 组织 ID
 * @returns 目标成员用户 ID 与角色，或 null
 */
export async function findImpersonationTarget(
  organizationId: string,
): Promise<{ userId: string; role: string } | null> {
  const rows = await db
    .select({ userId: memberTable.userId, role: memberTable.role })
    .from(memberTable)
    .where(eq(memberTable.organizationId, organizationId))
    .orderBy(asc(memberTable.createdAt))
    .limit(500);
  const owner = rows.find((row) => row.role.split(",").includes("owner"));
  if (owner) return owner;
  const admin = rows.find((row) => row.role.split(",").includes("admin"));
  if (admin) return admin;
  return rows[0] ?? null;
}

/**
 * 跨租户组织写桥接（W0 裁决：官方 admin 插件一次性 impersonation）。
 *
 * 1. 操作者本身是组织成员 → 直接用其会话头调用官方端点（组织 RBAC 原样生效）。
 * 2. 否则 → 官方 `impersonateUser` 为目标成员创建**一次性**会话，以该会话调官方
 *    端点，`finally` 立刻 `revokeUserSession` 吊销；`sessions.impersonated_by`
 *    即原生审计链，oRPC `auditWriteMiddleware` 另记操作者，双链齐全。
 * 3. 组织无任何成员（A-02 存量空壳）→ 先用官方 `addMember`（system action）把
 *    操作者以 owner 身份加入，再以其会话调用；与
 *    `scripts/backfill-org-members.ts` 的回填口径一致。
 *
 * @param actor - 操作者上下文
 * @param organizationId - 组织 ID
 * @param run - 官方端点调用（收到会话凭据：请求头 + 可选注入的模拟会话）
 * @returns 官方端点返回值
 */
export async function runAsOrganizationMember<T>(
  actor: OrganizationActor,
  organizationId: string,
  run: (credentials: OrganizationCallCredentials) => Promise<T>,
): Promise<T> {
  if (await isOrganizationMember(organizationId, actor.userId)) {
    return run({ headers: actor.headers });
  }

  const target = await findImpersonationTarget(organizationId);
  if (!target) {
    // 空壳组织兜底：官方 system action 直接补 owner 成员（无 session、无权限校验）
    await orgApi.addMember({
      body: { userId: actor.userId, role: "owner", organizationId },
    });
    return run({ headers: actor.headers });
  }

  const impersonated = await orgApi.impersonateUser({
    body: { userId: target.userId },
    headers: actor.headers,
  });
  try {
    return await run({ headers: actor.headers, context: { session: impersonated } });
  } finally {
    await orgApi.revokeUserSession({
      body: { sessionToken: impersonated.session.token },
      headers: actor.headers,
    });
  }
}
