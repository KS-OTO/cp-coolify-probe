/**
 * A-20/P1-8：插件端点写审计（organization / member / invitation）。
 *
 * **为什么不用 `databaseHooks`**：better-auth 1.7.14 的 organization 插件写库
 * 直接走 `ctx.context.adapter`（`plugins/organization/adapter.mjs`），不经过
 * `internalAdapter` 的 `with-hooks` 包装——挂在 `databaseHooks` 上的模型钩子
 * 对这些插件端点**永不触发**（历史实现因此是死代码）。官方为此提供
 * `organizationHooks`（`plugins/organization/types.d.mts`），本模块改为消费它。
 *
 * apikey 插件无等价 business hook：由 `api-key-server-plugin.ts` 在其原生
 * `/api-key/{create,update,delete}` after hooks 调用本模块补齐 `apikey.*` 审计；
 * oRPC 通道（`auditWriteMiddleware`）仍全量覆盖。
 *
 * 自研 DAL 直写（drizzle 原生语句）不经过插件，由各流显式 recordAudit/
 * auditWriteMiddleware 覆盖（裁决无双写）。
 */
import { resolveAuditRequestId } from "@/lib/audit-request-id";
import { resolveClientIp } from "@/lib/net/client-ip";

/** 插件模型审计行的窄化投影（各模型公共列子集；未知列忽略） */
interface PluginAuditRow {
  id?: string | undefined;
  userId?: string | undefined;
  inviterId?: string | undefined;
  name?: string | undefined;
  email?: string | undefined;
  role?: string | undefined;
  status?: string | undefined;
  organizationId?: string | undefined;
}

/** after-hook 上下文投影（会话操作者与请求头） */
interface PluginAuditContext {
  request?: { headers?: Headers | null } | null;
  context?: {
    session?: { user?: { id?: string; name?: string; role?: string } | null } | null;
  } | null;
}

export type PluginAuditResource = "organization" | "member" | "invitation" | "apikey";

/** 摘要文案（信息面：仅名称/邮箱/状态等低敏列，不落权限/Key 材料） */
const PLUGIN_SUMMARY_BUILDERS: Record<PluginAuditResource, (row: PluginAuditRow) => string> = {
  organization: (row) => `组织 ${row.name ?? row.id ?? ""}`,
  member: (row) =>
    `成员 ${row.role ?? ""}（user=${row.userId ?? "?"} org=${row.organizationId ?? "?"}）`,
  invitation: (row) => `邀请 ${row.email ?? ""}（${row.status ?? "pending"}）`,
  apikey: (row) => `API Key ${row.id ?? ""}`,
};

/** 操作归属：优先会话用户（HTTP 端点），退回行内主体（system action / 内部调用） */
const PLUGIN_ACTOR_FALLBACK_FIELD: Partial<Record<PluginAuditResource, keyof PluginAuditRow>> = {
  member: "userId",
  invitation: "inviterId",
  apikey: "userId",
};

function pluginAuditActor(
  resource: PluginAuditResource,
  row: PluginAuditRow,
  context: PluginAuditContext | null,
): string | undefined {
  const sessionUser = context?.context?.session?.user;
  if (sessionUser?.id) return sessionUser.id;
  const field = PLUGIN_ACTOR_FALLBACK_FIELD[resource];
  const fallback = field ? row[field] : undefined;
  return typeof fallback === "string" ? fallback : undefined;
}

/** 审计入参构造（链式窄化集中于此，钩子本体只保留 try/catch 骨架） */
function buildPluginAuditInput(
  resource: PluginAuditResource,
  event: "create" | "update" | "delete",
  row: PluginAuditRow,
  context: PluginAuditContext | null,
) {
  const sessionUser = context?.context?.session?.user;
  const headers = context?.request?.headers ?? null;
  const ip = resolveClientIp(headers);
  return {
    action: `${resource}.${event}`,
    resource,
    targetId: row.id,
    summary: PLUGIN_SUMMARY_BUILDERS[resource](row),
    userId: pluginAuditActor(resource, row, context),
    userName: sessionUser?.name,
    actorRole: sessionUser?.role,
    ip: ip ?? undefined,
    requestId: resolveAuditRequestId(headers),
    source: "plugin-hook" as const,
  };
}

/**
 * 写入一条插件模型审计（失败仅观测，绝不阻断业务端点——A-63 fail-open）。
 *
 * 经单一写入器 `recordAuditEvent`（词表归一 + 失败计数），来源标记
 * `plugin-hook`；`request_id` 取网关头或生成 UUID（organizationHooks 的
 * payload 不携带 request，退化为服务端 UUID）。
 *
 * @param resource - 目标资源
 * @param event - create / update / delete
 * @param row - 插件返回的行（id 与摘要列）
 * @param context - 操作者/请求投影（可为 null；organizationHooks 无 request）
 */
export async function recordPluginAudit(
  resource: PluginAuditResource,
  event: "create" | "update" | "delete",
  row: PluginAuditRow,
  context: PluginAuditContext | null,
): Promise<void> {
  const log = await import("@/data/audit-logs").catch(() => null);
  if (!log) return;
  try {
    await log.recordAuditEvent(buildPluginAuditInput(resource, event, row, context));
  } catch (error) {
    log.observeAuditWriteFailure(`operation-log:${resource}.${event}`, error);
  }
}

/** organizationHooks 回调参数（结构最小化，避免把官方内部类型泄漏到调用点） */
interface OrgHookPayload {
  organization?: { id?: string; name?: string } | null;
  member?: { id?: string; userId?: string; organizationId?: string; role?: string } | null;
  invitation?: { id?: string; email?: string; status?: string; inviterId?: string } | null;
  user?: { id?: string; name?: string } | null;
}

/** 由 hook payload 的操作者构造审计上下文（organizationHooks 不提供 request） */
function payloadContext(payload: OrgHookPayload): PluginAuditContext | null {
  const user = payload.user;
  return user?.id
    ? { context: { session: { user: { id: user.id, ...(user.name ? { name: user.name } : {}) } } } }
    : null;
}

/**
 * 官方 `organizationHooks` 审计装配（覆盖插件端点的组织/成员/邀请写入）。
 *
 * 返回对象直接传给 `organization({ organizationHooks })`；值为 async 函数，
 * 永不抛错（失败仅观测）。
 */
export function buildOrganizationAuditHooks() {
  return {
    ...buildOrganizationCrudHooks(),
    ...buildMembershipAuditHooks(),
  };
}

/** 组织行投影（OrgHookPayload → PluginAuditRow） */
const organizationRow = (p: OrgHookPayload): PluginAuditRow => ({
  id: p.organization?.id,
  name: p.organization?.name,
});

/** 组织 CRUD 审计（create/update/delete） */
function buildOrganizationCrudHooks() {
  return {
    afterCreateOrganization: async (payload: OrgHookPayload) => {
      await recordPluginAudit(
        "organization",
        "create",
        organizationRow(payload),
        payloadContext(payload),
      );
      if (payload.member) {
        await recordPluginAudit("member", "create", memberRowOf(payload), payloadContext(payload));
      }
    },
    afterUpdateOrganization: async (payload: OrgHookPayload) => {
      await recordPluginAudit(
        "organization",
        "update",
        organizationRow(payload),
        payloadContext(payload),
      );
    },
    afterDeleteOrganization: async (payload: OrgHookPayload) => {
      await recordPluginAudit(
        "organization",
        "delete",
        organizationRow(payload),
        payloadContext(payload),
      );
    },
  };
}

/** 成员行投影（组织创建/邀请接受时复用） */
function memberRowOf(p: OrgHookPayload): PluginAuditRow {
  return {
    id: p.member?.id,
    userId: p.member?.userId,
    organizationId: p.member?.organizationId,
    role: p.member?.role,
  };
}

/** 邀请行投影 */
function invitationRowOf(p: OrgHookPayload): PluginAuditRow {
  return {
    id: p.invitation?.id,
    email: p.invitation?.email,
    status: p.invitation?.status,
    organizationId: p.organization?.id,
  };
}

/** 成员/邀请审计（成员增删改 + 邀请创建/取消/接受） */
function buildMembershipAuditHooks() {
  return {
    afterAddMember: async (payload: OrgHookPayload) => {
      await recordPluginAudit("member", "create", memberRowOf(payload), payloadContext(payload));
    },
    afterUpdateMemberRole: async (payload: OrgHookPayload) => {
      await recordPluginAudit("member", "update", memberRowOf(payload), payloadContext(payload));
    },
    afterRemoveMember: async (payload: OrgHookPayload) => {
      await recordPluginAudit("member", "delete", memberRowOf(payload), payloadContext(payload));
    },
    afterCreateInvitation: async (payload: OrgHookPayload) => {
      await recordPluginAudit(
        "invitation",
        "create",
        invitationRowOf(payload),
        payloadContext(payload),
      );
    },
    afterCancelInvitation: async (payload: OrgHookPayload) => {
      await recordPluginAudit(
        "invitation",
        "delete",
        invitationRowOf(payload),
        payloadContext(payload),
      );
    },
    afterAcceptInvitation: async (payload: OrgHookPayload) => {
      await recordPluginAudit(
        "invitation",
        "update",
        invitationRowOf(payload),
        payloadContext(payload),
      );
      if (payload.member) {
        await recordPluginAudit("member", "create", memberRowOf(payload), payloadContext(payload));
      }
    },
  };
}
