import { APIError } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";

/**
 * better-auth api-key 服务端插件与统一验证器。
 *
 * 覆盖缺陷（docs/audit/auth/00-summary.md §3.2、§6.4、§9.1-4）：
 * - **A-14**：验证结果按 `configId` 分派——`default` 取 `referenceId` 为 userId；
 *   `organization` 取 `referenceId` 为 orgId，再解析「组织 + 成员关系 + 角色」。
 *   旧实现把 orgId 当 userId 查 profile → 恒 null → 组织 Key 100% 401。
 * - **A-15**：生成时经官方 `permissions.defaultPermissions` 写入创建者权限子集
 *   （客户端无法伪造：插件对客户端请求拒绝 `permissions` 等 server-only 字段）；
 *   per-Key 限流经官方 `rateLimit` 落库并在 `verifyApiKey` 内生效（不自研限流器）；
 *   读路径以 {@linkcode keyAllowsPermission} 二次收敛。
 * - **A-26**：legacy `api_keys` 进入只读双读窗口——插件「未命中」时回退查 legacy 并
 *   记日志；回退分支移除条件见 {@linkcode resolveLegacyFallback}。
 * - **A-48**：统一吊销出口 {@linkcode revokeApiKeysForUser} /
 *   {@linkcode revokeApiKeysForOrganization} / {@linkcode revokeApiKeysForMemberRemoval}。
 *
 * 档位（owner 裁定）：90/180/365 天；未显式指定时默认 **90 天**（Phase 7 取消
 * 「默认永不过期」，`defaultExpiresIn` 见 {@linkcode API_KEY_DEFAULT_EXPIRATION_DAYS}）。
 * 永不过期须创建方显式选择（创建后清空 `expires_at`，由 `@/data/api-keys` 承载）。
 * UI 侧档位见 auth-data-provider 的 `apiKeyPlugin({ keyExpiration })` 注册，两边必须一致。
 *
 * @remarks 本文件被 `plugins.ts` → `config.ts` 静态引用，属「认证配置模块」，
 * 因此 **不得静态引入 `server-only` + `@/db` 链**（否则 auth CLI / 独立脚本上下文
 * 求值即抛，同 `src/lib/auth/audit-hooks.ts` 先例）：数据访问一律经下方
 * `*Dal()` 运行期装载（模块缓存，首次之后零开销），类型面用 `import type`。
 */
import { apiKey } from "@better-auth/api-key";

import type { OrganizationApiKeyActor } from "@/data/api-keys";
import { contractInput } from "@/lib/contract/input";
import { asRecord, jsonObject } from "@/lib/json";

import {
  keyAllowsPermission,
  listAssignablePermissionPoints,
  toApiKeyStatements,
} from "./api-key-permissions";

/**
 * 权限子集纯函数保持本模块出口（历史调用方只 import 本文件）。
 * @see ./api-key-permissions
 */
export {
  API_KEY_WILDCARD_PERMISSION,
  keyAllowsPermission,
  listAssignablePermissionPoints,
  toApiKeyStatements,
} from "./api-key-permissions";

/**
 * 组织 Key 默认权限：租户只读（organization-api 可消费）。
 *
 * 组织 Key 不继承创建者的平台权限点，避免把管理员角色带入租户作用域；
 * 需要更高权限时由调用方显式声明（当前仅放开 read）。
 *
 * @param organizationId - 组织 ID（保留签名，官方回调要求）
 * @returns 插件可识别的 statements
 */
function resolveOrganizationDefaultPermissions(
  organizationId: string,
): Promise<Record<string, string[]>> {
  void organizationId;
  return Promise.resolve({ organization: ["read"] });
}

/** 从官方 create 返回值提取 key id。 */
function createdKeyId(returned: unknown): string | undefined {
  const id = asRecord(returned)?.id;
  return typeof id === "string" ? id : undefined;
}

/** `apikey.metadata` 中记录签发人的键（组织 Key 归属解析用） */
export const API_KEY_METADATA_CREATED_BY = "createdBy";

/** 可代表组织的成员角色（优先级顺序，与 organization 插件 creatorRole 口径一致） */
const ORGANIZATION_ACTOR_ROLES = ["owner", "admin"];

/** 默认有效期（天）：未显式指定 `expiresIn` 的 Key 落此档（Phase 7 取消「默认永不过期」） */
export const API_KEY_DEFAULT_EXPIRATION_DAYS = 90;

/** 允许显式选择的最短 / 最长有效期（天）；永不过期需创建方显式清空 `expires_at` */
export const API_KEY_MIN_EXPIRATION_DAYS = 90;
export const API_KEY_MAX_EXPIRATION_DAYS = 365;

/**
 * 服务端 Key 生命周期档位。
 *
 * @remarks `defaultExpiresIn` 在插件实现里以 **秒** 计（`getDate(defaultExpiresIn, "sec")`，
 * 官方文档写的「毫秒」与 1.7.14 实现不一致），而 `minExpiresIn` / `maxExpiresIn` 以天计。
 * 因此默认档必须换算成秒，否则 90 会被解释成 90 秒（密钥近似立即过期）。
 */
const KEY_EXPIRATION = {
  minExpiresIn: API_KEY_MIN_EXPIRATION_DAYS,
  maxExpiresIn: API_KEY_MAX_EXPIRATION_DAYS,
  defaultExpiresIn: API_KEY_DEFAULT_EXPIRATION_DAYS * 86_400,
};

/**
 * per-Key 限流默认值（A-15）。
 *
 * 官方插件在创建时把 `rateLimitMax/rateLimitTimeWindow` 写进 `apikey` 行，并在
 * `verifyApiKey` 内以条件自增消费配额（并发不可超限，超限抛 429 RATE_LIMITED），
 * 因此无需自研限流器；口径与 oRPC 全局 100 req/min 一致（契约红线 6）。
 */
const KEY_RATE_LIMIT = { enabled: true, timeWindow: 60_000, maxRequests: 100 };

/** Key 数据访问装载（见文件头 @remarks：配置模块不得拉 DB 链） */
function apiKeyDal() {
  return import("@/data/api-keys");
}

/** 用户实时状态装载（`@/data/profile` 亦引 `@/db`） */
function profileDal() {
  return import("@/data/profile");
}

/**
 * 解析 api-key 变更请求的目标 Key ID。
 *
 * @param body - better-auth 透传的请求体
 * @returns 合法字符串 ID；缺失或非字符串时返回 `null`
 */
function readApiKeyId(body: unknown): string | null {
  const keyId = asRecord(body)?.keyId;
  return typeof keyId === "string" ? keyId : null;
}

/**
 * 删除 Key 时清理 legacy 双读残留，防止已删 Key 经旧表复活。
 *
 * @param keyId - 目标 Key ID
 */
async function clearLegacyApiKeyOnDelete(keyId: string): Promise<void> {
  const { revokeLegacyApiKeyById } = await apiKeyDal();
  await revokeLegacyApiKeyById(keyId).catch(() => false);
}

/**
 * better-auth api-key 服务端插件（双配置：用户级 + 组织级）。
 *
 * @returns 插件实例（并入 betterAuth plugins 数组）
 */
export function buildApiKeyServerPlugin() {
  const plugin = apiKey([
    {
      configId: "default",
      references: "user",
      // 官方头与现有 Authorization: Bearer 并行；prefix/name 提高可识别性与审计质量
      apiKeyHeaders: ["x-api-key"],
      defaultPrefix: "cp_",
      requireName: true,
      // 安全红线：不把 API Key 当作浏览器会话。官方明确警告该选项会让泄露的
      // Key 冒充用户访问所有 session 端点（改密/2FA/会话管理）；本项目的 Key
      // 仅用于 Bearer/oRPC 通道，由自定义 verify + key 权限子集收敛。
      enableSessionForAPIKeys: false,
      keyExpiration: KEY_EXPIRATION,
      rateLimit: KEY_RATE_LIMIT,
      enableMetadata: true,
      permissions: {
        // referenceId 即签发者 userId（插件在归属解析之后才调用本钩子）
        defaultPermissions: async (referenceId: string) => {
          const { resolveCreatorPermissionPoints } = await apiKeyDal();
          return toApiKeyStatements(
            await resolveCreatorPermissionPoints(
              referenceId,
              await listAssignablePermissionPoints(),
            ),
          );
        },
      },
    },
    // 组织维度配置：租户 Key（organization-api 只读；用户契约不接受）。
    {
      configId: "organization",
      references: "organization",
      defaultPrefix: "cp_org_",
      requireName: true,
      enableSessionForAPIKeys: false,
      keyExpiration: KEY_EXPIRATION,
      rateLimit: KEY_RATE_LIMIT,
      enableMetadata: true,
      permissions: {
        defaultPermissions: (organizationId: string) =>
          resolveOrganizationDefaultPermissions(organizationId),
      },
    },
  ]);
  // 官方客户端创建（better-auth-ui）不带可信创建人：服务端钩子从会话注入
  // metadata.createdBy（官方 enableMetadata 字段），避免管理台组织 Key 归属缺失。
  const holder = contractInput<{
    hooks?: {
      before?: Array<{ matcher: (context: { path?: string }) => boolean; handler: unknown }>;
      after?: Array<{ matcher: (context: { path?: string }) => boolean; handler: unknown }>;
    };
  }>(plugin);
  holder.hooks ??= {};
  const hooks = holder.hooks;
  hooks.before ??= [];
  hooks.after ??= [];
  // 客户端 update 只允许改 name；metadata/enabled/expiresIn 是服务端策略面，
  // 否则可重绑 createdBy、复活已吊销 Key 或把过期时间清成永不过期。
  hooks.before.unshift({
    matcher: (context: { path?: string }) => context.path === "/api-key/update",
    handler: createAuthMiddleware(async (context) => {
      if (context.request || context.headers) {
        const body = jsonObject(context.body);
        if (body) {
          if (body.metadata !== undefined) {
            throw new APIError("BAD_REQUEST", { message: "metadata 由服务端维护" });
          }
          if (body.enabled !== undefined) {
            throw new APIError("BAD_REQUEST", { message: "Key 启用状态由服务端策略管理" });
          }
          if (body.expiresIn === null) {
            throw new APIError("BAD_REQUEST", { message: "不支持永不过期" });
          }
        }
      }
    }),
  });
  hooks.before.unshift({
    matcher: (context: { path?: string }) => context.path === "/api-key/create",
    handler: createAuthMiddleware(async (context) => {
      const userId = context.context.session?.user?.id;
      if (userId) {
        const body = jsonObject(context.body);
        if (body) body.metadata = withTrustedCreatedBy(body.metadata, userId);
      }
    }),
  });
  // before 阶段会话可能尚未解析（官方端点惰性取会话）：在响应后按行 ID 回填
  hooks.after.unshift({
    matcher: (context: { path?: string }) => context.path === "/api-key/create",
    handler: createAuthMiddleware(async (context) => {
      const userId = context.context.session?.user?.id;
      const id = createdKeyId(context.context.returned);
      if (userId && typeof id === "string") {
        const { setApiKeyCreatedBy } = await import("@/data/api-keys-admin");
        await setApiKeyCreatedBy(id, userId);
        // 原生客户端 create 不经过 oRPC auditWriteMiddleware；补插件审计（server-side 调用不重复）。
        if (context.request || context.headers) {
          const { recordPluginAudit } = await import("./plugin-model-audit");
          await recordPluginAudit(
            "apikey",
            "create",
            { id, userId },
            {
              context: {
                session: context.context.session ? { user: context.context.session.user } : null,
              },
              ...(context.request ? { request: context.request } : {}),
            },
          );
        }
      }
    }),
  });
  // update/delete 审计 + 删除时清理 legacy 双读残留（防止已删 Key 复活）。
  hooks.after.unshift({
    matcher: (context: { path?: string }) =>
      context.path === "/api-key/update" || context.path === "/api-key/delete",
    handler: createAuthMiddleware(async (context) => {
      if (context.request || context.headers) {
        const keyId = readApiKeyId(context.body);
        if (keyId) {
          const event: "update" | "delete" =
            context.path === "/api-key/delete" ? "delete" : "update";
          if (event === "delete") await clearLegacyApiKeyOnDelete(keyId);
          const userId = context.context.session?.user?.id;
          const { recordPluginAudit } = await import("./plugin-model-audit");
          await recordPluginAudit(
            "apikey",
            event,
            { id: keyId, userId },
            {
              context: {
                session: context.context.session ? { user: context.context.session.user } : null,
              },
              ...(context.request ? { request: context.request } : {}),
            },
          );
        }
      }
    }),
  });
  return plugin;
}

/**
 * 合并可信创建人到 metadata（保留其它字段，覆盖伪造值）。
 *
 * @param metadata - 官方 metadata（对象 / JSON 字符串 / 空）
 * @param userId - 当前会话用户 ID
 * @returns 含 `createdBy` 的 metadata 对象
 */
export function withTrustedCreatedBy(metadata: unknown, userId: string): Record<string, unknown> {
  let base: Record<string, unknown> = {};
  if (typeof metadata === "string") {
    try {
      const parsed: unknown = JSON.parse(metadata);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = asRecord(parsed);
      }
    } catch {
      base = {};
    }
  } else if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    base = asRecord(metadata);
  }
  return { ...base, [API_KEY_METADATA_CREATED_BY]: userId };
}

/** 统一验证器可区分的失败码（A-48 验收：过期 / 禁用 / 归属失效 / 限流彼此可辨） */
export type ApiKeyVerifyErrorCode =
  | "KEY_NOT_FOUND"
  | "KEY_EXPIRED"
  | "KEY_DISABLED"
  | "KEY_RATE_LIMITED"
  | "OWNER_UNAVAILABLE"
  | "ORG_NOT_FOUND"
  | "ORG_MEMBER_REQUIRED"
  | "SCOPE_DENIED";

/** Bearer Key 解析出的调用主体（组织维度额外带 organizationId / memberRole） */
export interface ApiKeyPrincipal {
  /** `apikey`（或 legacy `api_keys`）行 ID */
  keyId: string;
  /** 命中的插件配置 ID（`default` / `organization` / `legacy`） */
  configId: string;
  /** Key 归属类型 */
  kind: "user" | "organization";
  /** 生效用户 ID（组织 Key 为解析出的组织负责人） */
  userId: string;
  /** 用户平台角色（DB 实时） */
  role: string;
  /** 组织 ID（用户 Key / 个人空间为 null） */
  organizationId: string | null;
  /** 组织内角色（非组织 Key 为 null） */
  memberRole: string | null;
  /** Key 权限子集（null = 未声明子集） */
  permissions: Record<string, string[]> | null;
  /** 是否命中 legacy `api_keys` 双读窗口（A-26） */
  legacy: boolean;
}

/** 失败结果形状 */
export interface ApiKeyVerifyFailure {
  ok: false;
  status: 401 | 403 | 429;
  code: ApiKeyVerifyErrorCode;
  message: string;
}

/** 统一验证结果 */
export type ApiKeyVerifyResult = { ok: true; principal: ApiKeyPrincipal } | ApiKeyVerifyFailure;

/** 官方 verifyApiKey 响应最小读取面（工厂装配后端点类型丢失，运行时结构如下） */
interface PluginVerifyResponse {
  valid: boolean;
  /** 插件端点缺失/抛错——与「Key 未命中」区分，禁止回退 legacy */
  unavailable?: boolean;
  error?: { message?: string; code?: string } | null;
  key?: {
    id?: string | null;
    configId?: string | null;
    referenceId?: string | null;
    permissions?: Record<string, string[]> | null;
    metadata?: unknown;
  } | null;
}

/**
 * 统一 Bearer API Key 验证器（A-14/A-15/A-26 单点出口）。
 *
 * 流程：官方 `verifyApiKey`（启用态 / 过期 / 配额 / per-Key 限流由插件内部消费）
 * → 按 `configId` 分派归属 → 用户实时可用校验 → Key 权限子集二次收敛 →
 * 插件「未命中」时回退 legacy `api_keys`（只读双读窗口）。
 *
 * @param key - Bearer 明文 Key
 * @param requiredPermission - 调用方要求的权限点（可选，如 `users.delete`）
 * @returns 主体信息或可区分失败
 */
export async function verifyApiKeyForRequest(
  key: string,
  requiredPermission?: string,
): Promise<ApiKeyVerifyResult> {
  if (!key) return fail(401, "KEY_NOT_FOUND", "API Key 无效");

  const resolved = await resolveApiKeyPrincipal(key);
  if (!resolved.ok) return resolved;
  if (
    requiredPermission &&
    !keyAllowsPermission(resolved.principal.permissions, requiredPermission)
  ) {
    return fail(403, "SCOPE_DENIED", "API Key 权限不足");
  }
  return resolved;
}

/**
 * 中间件装配用的 Key 主体视图（Phase 7 收敛：configId 参与 context）。
 *
 * `organizationId` 仅在 `configId === "organization"` 时出现（组织 Key 的
 * `referenceId` 会被解析为组织负责人 `ownerId`，组织维度单独保留）。
 */
export interface ApiKeyActor {
  /** 生效用户 ID（用户 Key = 归属人；组织 Key = 解析出的组织负责人） */
  ownerId: string;
  /** 组织 ID（仅组织 Key） */
  organizationId?: string;
  /** Key 权限子集（`null` = 未声明；语义见 {@linkcode keyAllowsPermission}） */
  permissions: Record<string, string[]> | null;
  /** 命中的插件配置 ID（`default` / `organization` / legacy `legacy`） */
  configId: string;
}

/**
 * 解析 Bearer API Key 的调用主体（中间件单点入口，Phase 7）。
 *
 * 与 {@linkcode verifyApiKeyForRequest} 同源：官方 `verifyApiKey`（启用/过期/配额/
 * per-Key 限流）→ 按 `configId` 分派（`user` → `referenceId` 即 userId；
 * `organization` → `referenceId` 为 orgId，解析组织成员并校验角色）→ 用户实时可用
 * 状态；插件未命中时保留 legacy 只读回退（A-26）。任何失败一律返回 `null`
 * （中间件统一 401，不泄露失败细因）。
 *
 * @param input.key - Bearer 明文 Key
 * @returns 主体视图；无效 / 归属失效 / 被禁 / 限流均为 null
 */
export async function resolveApiKeyActor(input: { key: string }): Promise<ApiKeyActor | null> {
  const verified = await verifyApiKeyForRequest(input.key);
  if (!verified.ok) return null;
  const { principal } = verified;
  return {
    ownerId: principal.userId,
    ...(principal.organizationId ? { organizationId: principal.organizationId } : {}),
    permissions: principal.permissions,
    configId: principal.configId,
  };
}

/**
 * 解析 Key 主体：官方插件优先，仅「未命中」时回退 legacy（A-26 双读窗口）。
 *
 * 过期 / 禁用 / 限流是插件的确定性拒绝，回退 legacy 会绕过失效与配额语义，
 * 因此只有未命中才进入回退分支。
 * @param key - Bearer 明文 Key
 * @returns 主体或失败
 */
async function resolveApiKeyPrincipal(key: string): Promise<ApiKeyVerifyResult> {
  const verified = await runPluginVerify(key);
  if (verified.valid && verified.key) return resolveVerifiedPrincipal(verified.key);

  // 插件基础设施故障不得被误判为「未命中」而回退 legacy：回退会绕过插件侧的
  // 过期/禁用/限流语义，属 fail-open。仅明确的 KEY_NOT_FOUND 才进入双读窗口。
  if (verified.unavailable) return fail(401, "KEY_NOT_FOUND", "API Key 无效");
  const pluginFailure = classifyPluginFailure(verified);
  return pluginFailure.code === "KEY_NOT_FOUND" ? resolveLegacyFallback(key) : pluginFailure;
}

/**
 * 级联吊销出口（A-48）已拆至 `./api-key-revoke`；此处保持历史 import 稳定。
 */
export {
  revokeApiKeysForMemberRemoval,
  revokeApiKeysForOrganization,
  revokeApiKeysForUser,
} from "./api-key-revoke";

/** 调用官方 verifyApiKey（端点缺失/抛错一律收敛为「未命中」形状，由上层分类） */
async function runPluginVerify(key: string): Promise<PluginVerifyResponse> {
  const api = await getPluginApiKeyApi();
  if (!api) return { valid: false, error: null, key: null, unavailable: true };
  const response = await api.verifyApiKey({ body: { key } }).catch((error: unknown) => {
    console.warn("[auth] api-key verify 端点异常（fail-closed，不回退 legacy）", {
      message: String(error),
    });
    return null;
  });
  return response ?? { valid: false, error: null, key: null, unavailable: true };
}

/**
 * 取插件 verify 端点句柄。
 *
 * @remarks `@/lib/auth` 只能在调用期取：静态 import 会形成
 * index → config → plugins → 本模块 → index 的循环依赖（auth 实例在模块顶层求值）。
 * 端点类型经 `buildApiKeyServerPlugin()` 工厂装配后丢失（同
 * `src/actions/users.ts` setUserPassword 先例），运行时必然存在，故局部窄化。
 */
async function getPluginApiKeyApi(): Promise<{
  verifyApiKey: (args: { body: { key: string } }) => Promise<PluginVerifyResponse | null>;
} | null> {
  const { auth } = await import("@/lib/auth");
  const api = contractInput<{
    verifyApiKey?: (args: { body: { key: string } }) => Promise<PluginVerifyResponse | null>;
  }>(auth.api);
  if (!api.verifyApiKey) {
    console.warn("[auth] api-key verifyApiKey 端点不可用");
    return null;
  }
  return { verifyApiKey: api.verifyApiKey };
}

/** 插件失败映射为可区分错误码（无 error 体 / 未识别码一律视为未命中） */
function classifyPluginFailure(verified: PluginVerifyResponse): ApiKeyVerifyFailure {
  const code = verified.error?.code ?? "";
  if (code.includes("EXPIRED")) return fail(401, "KEY_EXPIRED", "API Key 已过期");
  if (code.includes("DISABLED")) return fail(401, "KEY_DISABLED", "API Key 已禁用");
  if (code.includes("RATE_LIMIT") || code.includes("USAGE_EXCEEDED")) {
    return fail(429, "KEY_RATE_LIMITED", "API Key 请求过于频繁");
  }
  return fail(401, "KEY_NOT_FOUND", "API Key 无效");
}

/** 按 configId 分派已验证 Key 的归属与可用性（A-14 核心） */
async function resolveVerifiedPrincipal(
  row: NonNullable<PluginVerifyResponse["key"]>,
): Promise<ApiKeyVerifyResult> {
  const configId = row.configId ?? "default";
  const keyId = row.id ?? "";
  const referenceId = row.referenceId ?? "";
  if (!keyId || !referenceId) return fail(401, "KEY_NOT_FOUND", "API Key 无效");

  const permissions = normalizePermissions(row.permissions);
  if (configId !== "organization") return resolveUserPrincipal(row, referenceId, permissions);
  return resolveOrganizationPrincipal(row, referenceId, permissions);
}

/** user 配置分派：referenceId 即 userId，实时校验存在且未被禁 */
async function resolveUserPrincipal(
  row: NonNullable<PluginVerifyResponse["key"]>,
  userId: string,
  permissions: Record<string, string[]> | null,
): Promise<ApiKeyVerifyResult> {
  const owner = await loadUserState(userId);
  if (!owner) return fail(401, "OWNER_UNAVAILABLE", "账号不可用");
  return {
    ok: true,
    principal: {
      keyId: row.id ?? "",
      configId: row.configId ?? "default",
      kind: "user",
      userId: owner.id,
      role: owner.role,
      organizationId: null,
      memberRole: null,
      permissions,
      legacy: false,
    },
  };
}

/** organization 配置分派：referenceId 是 orgId → 组织 + 成员 + 角色（A-14） */
async function resolveOrganizationPrincipal(
  row: NonNullable<PluginVerifyResponse["key"]>,
  organizationId: string,
  permissions: Record<string, string[]> | null,
): Promise<ApiKeyVerifyResult> {
  const { resolveOrganizationApiKeyActor } = await apiKeyDal();
  const actor: OrganizationApiKeyActor = await resolveOrganizationApiKeyActor(
    organizationId,
    await readMetadataCreatedBy(row.metadata),
    ORGANIZATION_ACTOR_ROLES,
  );
  if (actor.status === "org-not-found") return fail(401, "ORG_NOT_FOUND", "组织不存在");
  if (actor.status === "member-required") {
    return fail(403, "ORG_MEMBER_REQUIRED", "API Key 归属人已不是组织成员");
  }
  const owner = await loadUserState(actor.userId);
  if (!owner) return fail(401, "OWNER_UNAVAILABLE", "账号不可用");
  return {
    ok: true,
    principal: {
      keyId: row.id ?? "",
      configId: "organization",
      kind: "organization",
      userId: owner.id,
      role: owner.role,
      organizationId,
      memberRole: actor.role,
      permissions,
      legacy: false,
    },
  };
}

/**
 * A-26 只读双读窗口：插件未命中时回退查 legacy `api_keys` 并记日志。
 *
 * TODO(A-26) 移除本函数与 `resolveApiKeyPrincipal` 回退分支的条件（三者同时满足）：
 * 1. `bun --env-file=.env.local run scripts/migrate-api-keys.ts --apply` 已在全部环境执行；
 * 2. 迁移报告满足 `inserted + skippedExisting === legacy 总行数`（无残留未迁移行）；
 * 3. `api-key legacy fallback` 日志连续 30 天 0 命中（旧明文改由插件命中，
 *    命中归零说明外部调用方已换发插件 Key）。
 *
 * 回退期日志是判定条件 3 的唯一观测面；legacy Key 无权限子集声明（permissions 恒
 * null），需要最小权限的调用方应改用迁移后的插件 Key。
 */
async function resolveLegacyFallback(key: string): Promise<ApiKeyVerifyResult> {
  const { authenticateApiKey } = await apiKeyDal();
  const row = await authenticateApiKey(key).catch(() => null);
  if (!row) return fail(401, "KEY_NOT_FOUND", "API Key 无效");
  const owner = await loadUserState(row.userId);
  if (!owner) return fail(401, "OWNER_UNAVAILABLE", "账号不可用");
  console.warn("[auth] api-key legacy fallback", { keyId: row.id, prefix: row.prefix });
  return {
    ok: true,
    principal: {
      keyId: row.id,
      configId: "legacy",
      kind: "user",
      userId: owner.id,
      role: owner.role,
      organizationId: null,
      memberRole: null,
      permissions: null,
      legacy: true,
    },
  };
}

/** 用户实时可用状态（不存在 / 被禁 → null；以 DB 为准，规避会话缓存窗口） */
async function loadUserState(userId: string): Promise<{ id: string; role: string } | null> {
  const { getProfile } = await profileDal();
  const profile = await getProfile(userId).catch(() => null);
  if (!profile || profile.banned) return null;
  return { id: profile.id, role: profile.role ?? "user" };
}

/** Key 权限子集归一（非对象形态视为未声明） */
function normalizePermissions(
  value: Record<string, string[]> | null | undefined,
): Record<string, string[]> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string[]] =>
      Array.isArray(entry[1]) && entry[1].every((action) => typeof action === "string"),
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** 读 `metadata.createdBy`（官方插件可能返回对象或 JSON 字符串） */
async function readMetadataCreatedBy(metadata: unknown): Promise<string | null> {
  const { readApiKeyCreatedBy } = await apiKeyDal();
  if (typeof metadata === "string") return readApiKeyCreatedBy(metadata);
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  if (!(API_KEY_METADATA_CREATED_BY in metadata)) return null;
  const value: unknown = metadata[API_KEY_METADATA_CREATED_BY];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 失败结果构造（统一形状，避免各分支手写对象漂移） */
function fail(
  status: ApiKeyVerifyFailure["status"],
  code: ApiKeyVerifyErrorCode,
  message: string,
): ApiKeyVerifyFailure {
  return { ok: false, status, code, message };
}
