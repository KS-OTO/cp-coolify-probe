/**
 * 组织成员被移除 / 主动退出后的会话 active organization 清理。
 *
 * 官方 better-auth 1.7 的 `removeMember` 只清空**调用者当前会话**的
 * `activeOrganizationId`；`leave` 同样只清当前会话。同一用户在其它设备/浏览器
 * 上的会话仍指向已经不再属于他的组织（该列无外键约束，官方不清理），后续组织
 * 端点会落到幽灵租户。本模块两个挂载点：
 *
 * - `buildOrganizationSessionHooks()` → 官方 `organizationHooks.afterRemoveMember`
 *   （管理员/owner 移除成员；含 impersonation 通道）；
 * - `buildOrganizationSessionPlugin()` → `hooks.after` 匹配 `/organization/leave`
 *   （用户自行退出；该端点在本版本**不触发** organizationHooks，故需单独覆盖）。
 *
 * 两处都调用 DAL `clearActiveOrganizationForMember(organizationId, userId)`，
 * 按「组织 + 用户」批量置空，幂等且不会误清其它组织的 active org。
 *
 * @remarks 清理失败只观测不抛出：成员行此时已删除，钩子抛错会把成功端点变成 500。
 */
import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";

import { asRecord } from "@/lib/json";

/** `afterRemoveMember` 钩子的最小入参投影（官方 payload 的更宽类型不外泄） */
export interface OrganizationMemberRemovedPayload {
  member?: { userId?: string } | null;
  organization?: { id?: string } | null;
}

/** 审计钩子的最小契约（其余键原样透传，不复制审计实现） */
interface OrganizationAuditHooks {
  afterRemoveMember?: (payload: OrganizationMemberRemovedPayload) => Promise<void>;
  afterDeleteOrganization?: (payload: OrganizationMemberRemovedPayload) => Promise<void>;
  [key: string]: unknown;
}

/** 自行退出端点路径（better-auth 1.7.14 `leaveOrganization`，不走 organizationHooks） */
const LEAVE_ORGANIZATION_PATH = "/organization/leave";

/** fail-open 观测前缀（固定前缀便于日志检索/告警） */
const LOG_PREFIX = "[organization-session]";

/**
 * 清理指定成员在该组织的全部会话 active org（失败仅观测）。
 *
 * DAL 静态依赖 `@/lib/auth`，与本模块的装配点（`plugins.ts` → auth 实例）构成
 * 循环；故延迟加载，只在钩子真正触发时求值。
 *
 * @param organizationId - 组织 ID
 * @param userId - 被移除 / 主动退出的用户 ID
 */
async function clearForMember(organizationId: string, userId: string): Promise<void> {
  try {
    const { clearActiveOrganizationForMember } = await import("@/data/organizations");
    await clearActiveOrganizationForMember(organizationId, userId);
  } catch (error) {
    // 成员关系已删除：钩子抛错会让端点返回 500，故仅观测（不清理由调用方重试）
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- 单模板串 + 上下文对象
    console.error(
      `${LOG_PREFIX} 清理会话 active organization 失败（org=${organizationId}, user=${userId}）:`, // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring
      error,
    );
  }
  // 离组/被移除后，该成员签发的组织 Key 永久失效（不能因重新加入而复活）
  try {
    const { revokeApiKeysForMemberRemoval } = await import("./api-key-revoke");
    await revokeApiKeysForMemberRemoval(organizationId, userId);
  } catch (error) {
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- 单模板串 + 上下文对象
    console.error(
      `${LOG_PREFIX} 吊销成员组织 Key 失败（org=${organizationId}, user=${userId}）:`, // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring
      error,
    );
  }
}

/**
 * 官方 `organizationHooks` 的会话清理装配（管理员移除成员路径）。
 *
 * @returns 可直接与审计钩子合并的 `organizationHooks` 片段
 */
export function buildOrganizationSessionHooks() {
  return {
    afterRemoveMember: async (payload: OrganizationMemberRemovedPayload) => {
      const organizationId = payload.organization?.id;
      const userId = payload.member?.userId;
      if (!organizationId || !userId) return;
      await clearForMember(organizationId, userId);
    },
    afterDeleteOrganization: async (payload: { organization?: { id?: string } | null }) => {
      const organizationId = payload.organization?.id;
      if (!organizationId) return;
      try {
        const { revokeApiKeysForOrganization } = await import("./api-key-revoke");
        await revokeApiKeysForOrganization(organizationId);
      } catch (error) {
        // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- 单模板串 + 上下文对象
        console.error(`${LOG_PREFIX} 吊销组织 Key 失败（org=${organizationId}）:`, error); // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring
      }
    },
  };
}

/**
 * 审计钩子 + 会话清理钩子合并。
 *
 * `afterRemoveMember` 是两者唯一的同名键：直接 spread 会让后者覆盖前者
 * （成员删除审计丢失或会话未清理），故显式串联——先审计、后清理。
 *
 * @param auditHooks - `buildOrganizationAuditHooks()` 的返回值（其它键原样透传）
 * @returns 可直接传给 `organization({ organizationHooks })` 的对象
 */
export function mergeOrganizationHooks(auditHooks: OrganizationAuditHooks) {
  const sessionHooks = buildOrganizationSessionHooks();
  return {
    ...auditHooks,
    ...sessionHooks,
    afterRemoveMember: async (payload: OrganizationMemberRemovedPayload) => {
      await auditHooks.afterRemoveMember?.(payload);
      await sessionHooks.afterRemoveMember(payload);
    },
    afterDeleteOrganization: async (payload: { organization?: { id?: string } | null }) => {
      await auditHooks.afterDeleteOrganization?.(payload);
      await sessionHooks.afterDeleteOrganization(payload);
    },
  };
}

/**
 * 自行退出（`POST /organization/leave`）的会话清理插件。
 *
 * `hooks.after` 在失败响应（唯一 owner / 非成员）上也会执行，故先排除
 * `APIError`，避免把「退出失败」误判为成员关系已变更。
 *
 * @returns better-auth 插件（需排在 `nextCookies()` 之前）
 */
export function buildOrganizationSessionPlugin(): BetterAuthPlugin {
  return {
    id: "organization-session",
    hooks: {
      after: [
        {
          matcher: (context) => context.path === LEAVE_ORGANIZATION_PATH,
          handler: createAuthMiddleware(async (context) => {
            if (isAPIError(context.context.returned)) return;
            const organizationId = asRecord(context.body)?.organizationId;
            const userId = context.context.session?.user?.id;
            if (typeof organizationId !== "string" || !userId) return;
            await clearForMember(organizationId, userId);
          }),
        },
      ],
    },
  };
}
