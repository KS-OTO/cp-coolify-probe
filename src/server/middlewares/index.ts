/**
 * oRPC 中间件链（v2.1：认证 → 权限）。
 *
 * oRPC v2 Middleware 签名：
 * `(options: { context, next, path, ... }, input, output) => { context, output }`
 *
 * 契约 §8.4：认证中间件（解析用户）→ 权限中间件（校验 requiredPermission）。
 * 双通道认证（§8.1/§8.2）：会话 Cookie 或 Bearer API Key；
 * 被禁用户（banned）双通道一律 401（契约 ★P1-7）。
 *
 * @remarks
 * 中间件经 `base.middleware(...)` 构建（类型由 Builder 推断），
 * `requirePermission` 返回的中间件通过 `.use()` 挂到 procedure 上。
 */
import { ORPCError, os } from "@orpc/server";

import { resolveApiKeyActor } from "@/lib/auth/api-key-server-plugin";
import { getUserRole } from "@/lib/auth/session-user";
import { asRecord, jsonArray } from "@/lib/json";
import { displayText } from "@/lib/text";
import type { AuthType, AuthUser, Context } from "@/server/context";

import { hasDedicatedAudit } from "./audit-scope";
import { isWriteProcedure, procedureMethod } from "./procedure-method";
import { checkRateLimit } from "./rate-limit";
import { assertTwoFactorEnrollment } from "./two-factor-gate";

export { requirePermission } from "./permission-guard";

export { checkSensitiveRateLimit } from "./rate-limit";

/** 基础过程构造器（注入 Context 类型） */
export const base = os.$context<Context>();

/**
 * 认证中间件：解析会话或 API Key 双通道。
 *
 * 统一分支返回类型（显式 AuthOutContext），避免 TS 从分支 union 推断失败。
 */
type AuthOutContext = {
  user: AuthUser | null;
  authType: AuthType;
  keyPermissions?: Record<string, string[]> | null;
  apiKeyConfigId?: string;
  apiKeyOrganizationId?: string;
};

/** 从会话 Cookie 认证（成功返回 context，失败返回 null） */
async function authenticateSession(
  headers: Headers,
  requireLive: boolean,
  resHeaders: Headers | undefined,
): Promise<AuthOutContext | null> {
  const { auth } = await import("@/lib/auth");
  // 会话解析属「尽力识别」步骤：auth 基础设施故障（如 DB 不可达）降级为未认证，
  // 而非把请求（含公开端点）打成 500——需登录端点由 requireAuth/requirePermission
  // 正常返回 401/403；下方 banned 显式拒绝不在 catch 范围。
  // requireLive（#75）：写路径禁用 cookieCache，强制 DB 实时校验会话有效性，
  // 使「登出/吊销后旧 cookie 在缓存窗口内重放写请求」即时 401。
  // returnHeaders: true（W7）：取回 better-auth 刷新的会话 cookie（cookieCache
  // 窗口过期重建场景），经 ResponseHeadersHandlerPlugin 的 resHeaders 回写客户端。
  const result = await auth.api
    .getSession({ headers, query: { disableCookieCache: requireLive }, returnHeaders: true })
    .catch(() => null);
  const session = result?.response;
  if (!session?.user) return null;
  if (resHeaders && result) {
    for (const cookie of result.headers.getSetCookie()) {
      resHeaders.append("set-cookie", cookie);
    }
  }
  if (asRecord(session.user).banned === true) {
    throw new ORPCError("UNAUTHORIZED", { message: "账号不可用" });
  }
  return {
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: getUserRole(session.user) ?? "user",
    },
    authType: "session",
  };
}

/** 从 Authorization 头提取 Bearer token（无则返回 null） */
function extractBearerToken(headers: Headers): string | null {
  const authHeader = headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const key = authHeader.slice("Bearer ".length).trim();
  return key || null;
}

/** 从 Bearer API Key 认证（成功返回 context，Key 无效抛错，无 Key 返回 null） */
async function authenticateApiKeyChannel(
  headers: Headers,
  ip: string | undefined,
  resHeaders?: Headers,
): Promise<AuthOutContext | null> {
  const key = extractBearerToken(headers);
  if (!key) return null;
  // 插件优先 + legacy 未命中回退 + configId 分派（user / organization）统一在
  // resolveApiKeyActor 内完成；过期/禁用/限流是确定性拒绝，不回退 legacy。
  const actor = await resolveApiKeyActor({ key });
  if (actor) {
    // 组织 Key：主体是租户而非某个人，禁止借负责人身份进入用户契约；
    // 仅 organization-api 路由的 requireOrganizationKey 接受该上下文。
    if (actor.configId === "organization") {
      if (!actor.organizationId) {
        throw new ORPCError("UNAUTHORIZED", { message: "API Key 无效" });
      }
      await checkRateLimit(actor.organizationId, ip, resHeaders);
      return {
        user: null,
        authType: "api-key",
        keyPermissions: actor.permissions,
        apiKeyConfigId: actor.configId,
        apiKeyOrganizationId: actor.organizationId,
      };
    }
    return buildApiKeyContext(actor.ownerId, actor.permissions, {
      configId: actor.configId,
      ...(actor.organizationId ? { organizationId: actor.organizationId } : {}),
    });
  }
  // S7 多角色审查：无效 Key 走 IP 级限流——此前直接抛错绕过限流，
  // 攻击者可携带任意格式 Bearer 无成本触发 SHA-256 + 远程 DB 查询
  await checkRateLimit(undefined, ip, resHeaders);
  throw new ORPCError("UNAUTHORIZED", { message: "API Key 无效" });
}

/** 由归属用户 ID 构建认证上下文（禁用/注销账号一并拒绝） */
async function buildApiKeyContext(
  ownerId: string,
  keyPermissions: Record<string, string[]> | null,
  meta?: { configId?: string; organizationId?: string },
): Promise<AuthOutContext> {
  const { getProfile } = await import("@/data/profile");
  const profile = await getProfile(ownerId);
  // 被禁/已注销用户：API Key 通道一并拒绝（契约 §8.2 第 3 步 / ★P1-7 / 红线 10）
  if (!profile || profile.banned) {
    throw new ORPCError("UNAUTHORIZED", { message: "账号不可用" });
  }
  return {
    user: {
      id: ownerId,
      email: profile.email,
      name: profile.name,
      role: profile.role,
    },
    authType: "api-key",
    keyPermissions,
    ...(meta?.configId ? { apiKeyConfigId: meta.configId } : {}),
    ...(meta?.organizationId ? { apiKeyOrganizationId: meta.organizationId } : {}),
  };
}

/** TimeoutHandlerPlugin 只 abort signal；在认证/授权入口消费，避免已超时请求继续写库。 */
function throwIfTimedOut(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new ORPCError("TIMEOUT", { message: "请求处理超时，请稍后重试" });
  }
}

export const authMiddleware = base.middleware<AuthOutContext, unknown>(
  async ({ context, next, procedure }) => {
    throwIfTimedOut(context.signal);
    const { headers } = context;

    // #75：写路径（POST/PATCH/DELETE）禁用 cookieCache——登出/他端吊销后，
    // 旧 cookie 在缓存窗口内的重放写请求即时 401；读路径保持缓存语义
    // （性能留档：仅写路径多一次 DB 会话校验，见 issue #75）。
    // getOpenAPIMeta 判定写语义：PUT 纳入（oauth.rolesUpsert 等 PUT upsert 端点
    // 须落审计——SevereCuckoo 审计缺口修复，一处修两通道）
    const isWriteMethod = isWriteProcedure(procedure);

    // 通道 1：会话 Cookie（resHeaders 由 ResponseHeadersHandlerPlugin 注入，
    // 直调场景 undefined 安全跳过——W7 cookie 刷新转发）
    const sessionAuth = await authenticateSession(headers, isWriteMethod, context.resHeaders);
    if (sessionAuth) {
      return next({ context: sessionAuth });
    }

    // 通道 2：Bearer API Key
    const keyAuth = await authenticateApiKeyChannel(headers, context.ip, context.resHeaders);
    if (keyAuth) {
      return next({ context: keyAuth });
    }

    // 未认证
    // 未认证流量按 IP 限流（F6：IP 兜底分支此前不可达，防匿名滥用）
    await checkRateLimit(undefined, context.ip, context.resHeaders);
    const outContext: AuthOutContext = { user: null, authType: "none" };
    return next({ context: outContext });
  },
);

/**
 * 可选认证中间件：公开端点使用。
 *
 * 与 `authMiddleware` 的区别：无凭证、无效 Bearer、组织 Key 均安静降级为游客，
 * 不把公开内容请求打成 401；有效用户会话/用户 Key 仍注入身份，供审计与个性化使用。
 * 被禁账号仍显式拒绝（安全红线不因公开端点放宽）。
 */
async function optionalApiKeyContext(headers: Headers): Promise<AuthOutContext | null> {
  const key = extractBearerToken(headers);
  if (!key) return null;
  try {
    const actor = await resolveApiKeyActor({ key });
    if (!actor || actor.configId === "organization") return null;
    return await buildApiKeyContext(actor.ownerId, actor.permissions, {
      configId: actor.configId,
      ...(actor.organizationId ? { organizationId: actor.organizationId } : {}),
    });
  } catch {
    return null;
  }
}

export const optionalAuthMiddleware = base.middleware<AuthOutContext, unknown>(
  async ({ context, next, procedure }) => {
    const sessionAuth = await authenticateSession(
      context.headers,
      isWriteProcedure(procedure),
      context.resHeaders,
    );
    if (sessionAuth) return next({ context: sessionAuth });
    const keyAuth = await optionalApiKeyContext(context.headers);
    if (keyAuth) return next({ context: keyAuth });
    // 公开端点仍按 IP 兜底限流：可选认证只放宽“无凭证 401”，不放宽匿名滥用面。
    await checkRateLimit(undefined, context.ip, context.resHeaders);
    return next({ context: { user: null, authType: "none" } });
  },
);

/**
 * 认证守卫中间件：要求已登录（会话或 API Key），且用户存在。
 */
export const requireAuthMiddleware = base.middleware(async ({ context, next, procedure }) => {
  throwIfTimedOut(context.signal);
  if (!context.user) {
    throw new ORPCError("UNAUTHORIZED", { message: "请先登录" });
  }
  // 限流（红线 6）：认证通过后按用户限流（requirePermission 挂载点同口径）
  await checkRateLimit(context.user.id, context.ip, context.resHeaders);
  // 用户存在性/禁用校验（契约 §8.2 第 3 步）：以 DB 实时 profile 为准，
  // 规避 better-auth cookieCache 5 分钟快照窗口（R2-F2 / 红线 10 即时性）
  const { getProfile } = await import("@/data/profile");
  const profile = await getProfile(context.user.id);
  if (!profile || profile.banned) {
    throw new ORPCError("UNAUTHORIZED", { message: "账号不可用" });
  }
  // 强制 2FA：权限/身份确认后再判定，避免低权限请求产生额外查询。
  await assertTwoFactorEnrollment(context.user.id, procedure);
  return next();
});

/**
 * 组织 Key 守卫：只接受 organization 配置的 Bearer Key，并校验租户只读权限。
 *
 * 组织 Key 的主体是组织（user 为空），不得通过用户/权限点契约；仅
 * organization-api 路由消费。Key 未声明权限视为 fail-closed。
 */
export const requireOrganizationKey = base.middleware(async ({ context, next }) => {
  if (
    context.authType !== "api-key" ||
    context.apiKeyConfigId !== "organization" ||
    !context.apiKeyOrganizationId
  ) {
    throw new ORPCError("UNAUTHORIZED", { message: "需要组织 API Key" });
  }
  const actions = context.keyPermissions?.organization ?? [];
  if (!actions.includes("read") && !actions.includes("*")) {
    throw new ORPCError("FORBIDDEN", { message: "API Key 权限不足" });
  }
  return next();
});

/**
 * 交互会话守卫：拒绝 API Key（Bearer）通道。
 *
 * 账号删除、会话枚举/吊销、凭证变更等不可逆/高敏操作必须由浏览器会话发起；
 * API Key 是自动化凭证，不得替代用户在场确认。
 */
export const requireSessionAuth = base.middleware(async ({ context, next }) => {
  if (context.authType !== "session") {
    throw new ORPCError("FORBIDDEN", { message: "该操作仅支持登录会话" });
  }
  return next();
});

/** 写操作（POST/PATCH/DELETE/PUT）→ 词表动作（`<resource>.<action>`，红线 7 / P1-5） */
const ACTION_BY_PATH_KEYWORD: Record<string, string> = {
  revoke: "revoke",
  delete: "delete",
  logout: "logout",
  read: "update",
  status: "update",
  role: "update",
  email: "update",
  password: "update",
};

/**
 * 路由键 → 规范资源名（与 AUDIT_OPERATION / 插件钩子词表对齐）。
 *
 * 例：oRPC 路由键 `apiKeys` 生成 `apikey.*`（与 `APIKEY_CREATE` 一致），
 * `users` → `user.*`（与 `USER_UPDATE` 一致）——避免同一资源出现复数/单数
 * 两个筛选选项。
 */
const AUDIT_RESOURCE_ALIASES: Record<string, string> = {
  users: "user",
  roles: "role",
  apikeys: "apikey",
  organizations: "organization",
  members: "member",
  invitations: "invitation",
  notifications: "notification",
};

/** 资源段归一（首个路径段；别名折叠 + 非词表字符归一，与 recordAuditEvent 词表对齐） */
function auditResourceOf(path: readonly string[]): string {
  const resource = (path[0] ?? "unknown")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return AUDIT_RESOURCE_ALIASES[resource] ?? (resource || "unknown");
}

/**
 * 由写操作路径 + 方法派生合规操作类型（`<resource>.<action>`）。
 *
 * @param path - procedure 路径段
 * @param method - OpenAPI 方法
 * @returns 词表值（≤64 字符，由 recordAuditEvent 兜底归一）
 */
function deriveOperationType(path: readonly string[], method: string): string {
  // 只看资源段之后的部分：资源本身可能叫 email（如 /system/email/providers），
  // 不能因此把 create/delete 误判为 update
  const actionSegments = path.slice(1).join("/").toLowerCase();
  for (const keyword of Object.keys(ACTION_BY_PATH_KEYWORD)) {
    if (actionSegments.includes(keyword)) {
      return `${auditResourceOf(path)}.${ACTION_BY_PATH_KEYWORD[keyword] ?? "update"}`;
    }
  }
  if (method === "POST") return `${auditResourceOf(path)}.create`;
  if (method === "DELETE") return `${auditResourceOf(path)}.delete`;
  // PATCH / PUT（oauth.rolesUpsert 等 upsert 端点）语义为更新
  return `${auditResourceOf(path)}.update`;
}

/** 提取失败审计错误码（ORPCError.code 优先；未知异常不写错误码） */
function extractAuditErrorCode(error: unknown): string | undefined {
  if (error instanceof ORPCError) return displayText(error.code).slice(0, 64);
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const code = error.code;
  return typeof code === "string" && code.length > 0 ? code.slice(0, 64) : undefined;
}

/** 从写操作入参提取目标资源 ID（id / targetUserId / ids 首项） */
function extractTargetId(input: unknown): string | undefined {
  const raw = asRecord(input);
  const targetUserId = raw.targetUserId;
  if (typeof targetUserId === "string") return targetUserId;
  const id = raw.id;
  if (typeof id === "string") return id;
  const first = jsonArray(raw.ids)?.[0];
  return typeof first === "string" ? first : undefined;
}

/**
 * 从写操作入参提取目标业务标题（#126：summary 语义化，对齐需求 S3-04
 * 「summary 仅含标题/变更类别」——变更类别即 operationType 列，此处补标题）。
 *
 * 探测顺序：顶层 title / body.title（PATCH 包裹形态）/ name；仅接受非空字符串，
 * 截断至 50 字符防日志膨胀；绝不提取正文/凭据类字段（脱敏红线）。
 *
 * @param input - procedure 写操作入参
 * @returns 目标标题（无则 null）
 */
function extractTargetLabel(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const record = asRecord(input);
  const candidates = [record.title, record.body, record.name];
  for (const candidate of candidates) {
    if (typeof candidate === "object" && candidate !== null) {
      const bodyTitle = asRecord(candidate).title;
      if (typeof bodyTitle === "string" && bodyTitle.trim()) {
        return bodyTitle.trim().slice(0, 50);
      }
      continue;
    }
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim().slice(0, 50);
    }
  }
  return null;
}

/**
 * 写操作审计落库（失败静默，不阻断业务——单一写入器 `recordAuditEvent` 内部
 * 已做失败计数；此处 try/catch 仅兜底动态 import 失败）。
 *
 * summary 含方法+路径，并在入参可提取标题时附加业务语义（#126 / S3-04）。
 * `status=error` 行必带 `errorCode`（ORPCError code），供管理端定位失败原因。
 *
 * @param context - 请求上下文（操作人 / IP / requestId）
 * @param path - procedure 路径（targetResource 取首段）
 * @param method - OpenAPI 方法（POST/PATCH/DELETE/PUT）
 * @param input - 写操作入参（用于提取目标 ID 与标题）
 * @param status - 结果状态（success / error）
 * @param errorCode - 失败错误码（成功省略）
 */
async function writeAuditRecord(
  context: Context,
  path: readonly string[],
  method: string,
  input: unknown,
  status: "success" | "error",
  errorCode?: string,
): Promise<void> {
  try {
    const { recordAuditEvent } = await import("@/data/audit-logs");
    // #126：summary = 方法+路径 + 目标标题（有则附加），对齐 S3-04 语义要求
    const targetLabel = extractTargetLabel(input);
    const summary = targetLabel
      ? `oRPC ${method} /${path.join("/")}｜${targetLabel}`
      : `oRPC ${method} /${path.join("/")}`;
    await recordAuditEvent({
      action: deriveOperationType(path, method),
      resource: auditResourceOf(path),
      userId: context.user?.id,
      userName: context.user?.name,
      actorRole: context.user?.role,
      targetId: extractTargetId(input),
      summary,
      ip: context.ip,
      requestId: context.requestId,
      status,
      ...(errorCode ? { errorCode } : {}),
      // 与 @/data/audit-logs AUDIT_SOURCE.ORPC 同值（此处避免动态模块常量依赖）
      source: "orpc",
    });
  } catch {
    // 审计日志写入失败不应阻断业务操作
  }
}

/**
 * 写操作审计中间件（红线 7 / P1-5 修复）。
 *
 * 对 POST/PATCH/DELETE/PUT 写操作：
 * - 成功：整条链（含权限校验与 handler）执行后写 `status=success` 行；
 * - 失败：handler/权限抛错时写 `status=error` + `errorCode` 行，随后**原样重抛**
 *   （审计绝不吞错）；
 * - 排除已有专用审计的路径（{@link DEDICATED_AUDIT_PATH_PREFIXES}），防双写。
 *
 * 覆盖 API Key 通道与 oRPC 直连的全部增删改。
 * 用法：`implement(contract).$context<Context>().use(authMiddleware).use(auditWriteMiddleware)`
 * 仅挂到含写操作的 procedure 域。
 */
export const auditWriteMiddleware = base.middleware(
  async ({ context, next, procedure, path }, input) => {
    const method = procedureMethod(procedure) ?? "GET";
    const isWriteMethod = isWriteProcedure(procedure);
    // 专用审计路径（auth 钩子/插件钩子已写细粒度行）不再写通用行
    if (!isWriteMethod || hasDedicatedAudit(path, procedure)) {
      return next();
    }
    try {
      const result = await next();
      await writeAuditRecord(context, path, method, input, "success");
      return result;
    } catch (error) {
      await writeAuditRecord(context, path, method, input, "error", extractAuditErrorCode(error));
      throw error;
    }
  },
);
