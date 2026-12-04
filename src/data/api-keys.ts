/**
 * API Key 数据访问层（A-15/A-26 收敛后：better-auth api-key 插件为唯一签发事实源）
 *
 * 安全红线（契约 §5.8 / §11 红线 1）：DB 仅存哈希 + 前缀，完整 Key 只在创建时明文
 * 返回一次；查询按摘要精确匹配。
 * 双表口径（A-15「两套事实源」修复）：
 * - `apikey`（插件表）：本轮起 **所有新签发 Key** 走官方 `createApiKey`（服务端调用），
 *   因此 Key 自带创建者权限子集与 per-Key 限流参数（见
 *   `src/lib/auth/api-key-server-plugin.ts`）；
 * - `api_keys`（legacy 表）：**只读**。写路径已停用，存量行由
 *   `scripts/migrate-api-keys.ts` 迁入插件表；验证侧在迁移窗口内保留回退双读
 *   （A-26，移除条件见 `resolveLegacyFallback`）。
 *   本文件的读/吊销/删除入口一律「插件优先、legacy 兜底」，调用方无需感知来源。
 */
import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { apikey } from "@/db/schema/api-key";
import { apiKeys } from "@/db/schema/api-keys";
import { memberTable, organizationTable } from "@/db/schema/organization-plugin";
import { roles } from "@/db/schema/roles";
import { users } from "@/db/schema/users";

import {
  API_KEY_ORGANIZATION_CONFIG_ID,
  API_KEY_USER_CONFIG_ID,
  pluginToDTO,
  readApiKeyCreatedBy,
  toDTO,
} from "./api-keys-mappers";
import { apiKeyOrderBy, DEFAULT_API_KEY_SORT, type ApiKeySort } from "./api-keys-sort";

export { pluginToDTO, readApiKeyCreatedBy };

/** API Key 列表项 DTO */
export interface ApiKeyDTO {
  id: string;
  name: string;
  prefix: string;
  status: "active" | "revoked";
  /** 创建来源（#137：manual=面板会话操作，api=REST 端点自助创建） */
  createdVia: "manual" | "api";
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  revokedAt: Date | null;
}

/** 创建 API Key 入参 */
export interface CreateApiKeyInput {
  userId: string;
  name: string;
  /**
   * 过期时间：`Date` = 指定过期；`null` = 显式「永不过期」；缺省 = 服务端默认 90 天。
   *
   * Phase 7：默认档由插件 `keyExpiration.defaultExpiresIn` 承担（不再默认永不过期），
   * 显式永不过期是本层创建后清空 `apikey.expires_at` 的唯一入口。
   */
  expiresAt?: Date | null;
  /** 创建来源（#137：会话操作=manual，API Key 认证自助创建=api） */
  createdVia: "manual" | "api";
  /** 插件配置 ID（`default` = 用户级；`organization` = 组织级） */
  configId?: string;
  /** 组织 ID（`configId === "organization"` 时必填） */
  organizationId?: string;
}

/** 创建结果（含一次明文） */
export interface CreateApiKeyResult {
  key: ApiKeyDTO;
  /** 完整明文 Key（仅此一次返回） */
  plaintext: string;
}

/** 插件配置 ID：用户级（默认） */
const USER_CONFIG_ID = API_KEY_USER_CONFIG_ID;

/** 插件配置 ID：组织级（`referenceId` 为 orgId，`metadata.createdBy` 记签发人） */
export const ORGANIZATION_CONFIG_ID = API_KEY_ORGANIZATION_CONFIG_ID;

/**
 * 创建通道已拆至 `./api-keys-create`（≤500 行门）；此处保持对调用方的稳定出口。
 */
export { ApiKeyCreateError, createApiKey, type ApiKeyCreateErrorCode } from "./api-keys-create";

/**
 * 查询某用户的 legacy Key 列表（A-26 只读窗口）。
 * @param userId - 所属用户
 * @param sort - 排序描述（缺省创建时间倒序）
 * @returns Key 列表
 */
export async function listApiKeysByUser(
  userId: string,
  sort: ApiKeySort = DEFAULT_API_KEY_SORT,
): Promise<ApiKeyDTO[]> {
  const rows = await db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(apiKeyOrderBy(sort, { createdAt: apiKeys.createdAt, name: apiKeys.name }));
  return rows.map(toDTO);
}

/**
 * 查询某用户的插件 Key 列表（单一事实源；缺省按创建时间倒序）。
 * @param userId - 所属用户（`apikey.referenceId`）
 * @param configId - 配置 ID（缺省 `default`；传 `null` 不限定配置）
 * @param sort - 排序描述（缺省创建时间倒序）
 * @returns Key 列表
 */
export async function listPluginApiKeysByUser(
  userId: string,
  configId: string | null = USER_CONFIG_ID,
  sort: ApiKeySort = DEFAULT_API_KEY_SORT,
): Promise<ApiKeyDTO[]> {
  const conditions = [eq(apikey.referenceId, userId)];
  if (configId) conditions.push(eq(apikey.configId, configId));
  const rows = await db
    .select()
    .from(apikey)
    .where(and(...conditions))
    .orderBy(apiKeyOrderBy(sort, { createdAt: apikey.createdAt, name: apikey.name }));
  return rows.map(pluginToDTO);
}

/**
 * 查询某用户签发的组织 Key（`configId=organization` + `metadata.createdBy`）。
 *
 * 组织 Key 的 `referenceId` 是 orgId，不能按用户归属查询；「我的 Key」列表按签发人
 * 聚合，便于成员吊销自己签发的组织凭证（组织维度越权仍由角色/成员校验兜底）。
 *
 * @param userId - 签发人用户 ID
 * @param limit - 扫描上限（默认 200）
 * @param sort - 排序描述（缺省创建时间倒序）
 * @returns 该用户签发的组织 Key 列表
 */
export async function listOrganizationApiKeysByCreator(
  userId: string,
  limit = 200,
  sort: ApiKeySort = DEFAULT_API_KEY_SORT,
): Promise<ApiKeyDTO[]> {
  const rows = await db
    .select()
    .from(apikey)
    .where(eq(apikey.configId, ORGANIZATION_CONFIG_ID))
    .orderBy(apiKeyOrderBy(sort, { createdAt: apikey.createdAt, name: apikey.name }))
    .limit(limit);
  return rows.flatMap((row) =>
    row.configId === ORGANIZATION_CONFIG_ID && readApiKeyCreatedBy(row.metadata) === userId
      ? [pluginToDTO(row)]
      : [],
  );
}

/**
 * 按 id 查询 Key（校验归属；插件行优先，legacy 行兜底）。
 *
 * 归属判定：插件行 `referenceId === userId`（用户 Key / 组织 Key 的 orgId 直配）或
 * `metadata.createdBy === userId`（成员自己签发的组织 Key）；legacy 行按 `user_id`。
 *
 * @param id - Key 记录 id
 * @param userId - 归属用户（越权返回 null）
 * @returns Key 或 null
 */
export async function getApiKeyById(id: string, userId: string): Promise<ApiKeyDTO | null> {
  const [pluginRow] = await db.select().from(apikey).where(eq(apikey.id, id)).limit(1);
  if (pluginRow) {
    const owned =
      pluginRow.referenceId === userId || readApiKeyCreatedBy(pluginRow.metadata) === userId;
    return owned ? pluginToDTO(pluginRow) : null;
  }

  const [row] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
    .limit(1);
  return row ? toDTO(row) : null;
}

/**
 * 吊销 API Key（插件行优先，legacy 行兜底）。
 *
 * - 用户 Key（`referenceId === actorUserId`）→ 优先官方 `updateApiKey`，失败降级 DAL；
 * - 组织 Key（`referenceId === orgId`）→ 调用方若为签发人（`metadata.createdBy`），
 *   官方端点要求组织角色会话，服务端路径直接 DAL 失效（单源语义与级联一致）。
 *
 * @param id - Key 记录 id
 * @param actorUserId - 操作者（提供时本人 Key 走官方 `updateApiKey`；缺失/越权降级 DAL 直写）
 * @returns 是否吊销成功（不存在/已吊销返回 false）
 */
export async function revokeApiKey(id: string, actorUserId?: string): Promise<boolean> {
  const [pluginRow] = await db
    .select({ id: apikey.id, referenceId: apikey.referenceId, enabled: apikey.enabled })
    .from(apikey)
    .where(eq(apikey.id, id))
    .limit(1);
  if (pluginRow) {
    if (!pluginRow.enabled) return false;
    if (actorUserId && actorUserId === pluginRow.referenceId) {
      const viaOfficial = await revokePluginKeyViaOfficial(id, actorUserId);
      if (viaOfficial) return true;
    }
    const updated = await db
      .update(apikey)
      .set({ enabled: false, updatedAt: new Date() })
      .where(and(eq(apikey.id, id), eq(apikey.enabled, true)))
      .returning({ id: apikey.id });
    return updated.length > 0;
  }

  const [row] = await db
    .update(apiKeys)
    .set({ status: "revoked", revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.status, "active")))
    .returning();
  return row !== undefined;
}

/**
 * 删除已吊销的 API Key（#135，物理移除记录；插件行优先）。
 *
 * 红线：仅已失效（`enabled=false` / `status=revoked`）可删——active Key 不可直接删除，
 * 须先吊销以保留显式失效语义；userId 传入时叠加归属过滤（本人路径），缺省为特权路径。
 *
 * @param id - Key ID
 * @param userId - 归属过滤（非特权路径必传）
 * @returns 是否删除成功（不存在/未吊销返回 false）
 */
export async function deleteRevokedApiKey(id: string, userId?: string): Promise<boolean> {
  const pluginConditions = [eq(apikey.id, id), eq(apikey.enabled, false)];
  if (userId) {
    pluginConditions.push(eq(apikey.referenceId, userId));
  }
  const pluginDeleted = await db
    .delete(apikey)
    .where(and(...pluginConditions))
    .returning({ id: apikey.id });
  if (pluginDeleted.length > 0) return true;

  const conditions = [eq(apiKeys.id, id), eq(apiKeys.status, "revoked")];
  if (userId) {
    conditions.push(eq(apiKeys.userId, userId));
  }
  const [row] = await db
    .delete(apiKeys)
    .where(and(...conditions))
    .returning();
  return row !== undefined;
}

/**
 * 续期与 legacy 通道已拆至独立模块（单文件 ≤500 行门）；此处保持稳定出口。
 *
 * - `./api-keys-renew`（#136：续期一年）
 * - `./api-keys-legacy`（A-26 双读验证 / 插件删除后清理残留）
 */
export { API_KEY_RENEW_WINDOW_MS, renewApiKeyExpiry } from "./api-keys-renew";
export { authenticateApiKey, revokeLegacyApiKeyById } from "./api-keys-legacy";

/**
 * 管理台全平台 Key 列表已拆至 `./api-keys-admin`（≤500 行门 + 归属信息补齐）。
 * 此处保持对调用方的稳定出口。
 */
export {
  ADMIN_API_KEY_SCAN_LIMIT,
  pageApiKeysForAdmin,
  type AdminApiKeyDTO,
  type AdminApiKeyOwner,
  type AdminApiKeyPage,
  type AdminApiKeyQuery,
} from "./api-keys-admin";

/**
 * 解析创建者可授予 Key 的权限点（A-15：生成时写入创建者权限子集）。
 *
 * 口径同 `src/lib/auth/permissions.ts`：admin 全量；自定义角色取 `roles.permissions
 * ∩ 可发放全集`；用户/角色缺失或禁用 → 空集（fail-closed，Key 仅可走自助端点）。
 * @param userId - 创建者（`apikey.referenceId`，user 配置）
 * @param assignable - 本流允许发放给 Key 的权限点全集
 * @returns 权限点列表（可为空）
 */
export async function resolveCreatorPermissionPoints(
  userId: string,
  assignable: readonly string[],
): Promise<string[]> {
  const [user] = await db
    .select({ role: users.role, banned: users.banned })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || user.banned) return [];
  const role = user.role ?? "user";
  if (role === "admin") return [...assignable];
  const [row] = await db
    .select({ permissions: roles.permissions, enabled: roles.enabled })
    .from(roles)
    .where(eq(roles.name, role))
    .limit(1);
  if (!row || !(row.enabled ?? true)) return [];
  const assignableSet = new Set(assignable);
  return [...new Set((row.permissions ?? []).filter((point) => assignableSet.has(point)))];
}

/** 组织 Key 归属人解析结果（A-14：组织 + 成员 + 角色三要素） */
export type OrganizationApiKeyActor =
  | { status: "ok"; userId: string; role: string }
  | { status: "org-not-found" }
  | { status: "member-required" };

/**
 * 解析组织 Key 的生效归属人（A-14，fail-closed）。
 *
 * 1. 组织不存在（已删除）→ `org-not-found`；
 * 2. `createdBy` 已知（签发时写入 metadata）→ 必须**仍是**组织成员且角色命中
 *    `allowedRoles`，否则 `member-required`（成员被移除后其签发的组织 Key 立即失效，
 *    不依赖跨流吊销钩子是否已经落地）；
 * 3. `createdBy` 未知（改造前经官方客户端端点签发）→ 取 `allowedRoles` 中优先级最高
 *    角色（owner > admin）的成员；无则 `member-required`（A-02 零成员壳组织）。
 * @param organizationId - 组织 ID（`apikey.referenceId`，organization 配置）
 * @param createdBy - `metadata.createdBy`（可空）
 * @param allowedRoles - 可代表组织的成员角色（按优先级顺序）
 * @returns 归属解析结果
 */
/** `organization` 插件允许一行多角色（逗号连接，同 findImpersonationTarget 口径） */
const roleNames = (role: string): Set<string> =>
  new Set(role.split(",").map((value) => value.trim()));

export async function resolveOrganizationApiKeyActor(
  organizationId: string,
  createdBy: string | null,
  allowedRoles: readonly string[] = ["owner", "admin"],
): Promise<OrganizationApiKeyActor> {
  const [organization] = await db
    .select({ id: organizationTable.id })
    .from(organizationTable)
    .where(eq(organizationTable.id, organizationId))
    .limit(1);
  if (!organization) return { status: "org-not-found" };

  const members = await db
    .select({ userId: memberTable.userId, role: memberTable.role })
    .from(memberTable)
    .where(eq(memberTable.organizationId, organizationId))
    .orderBy(desc(memberTable.createdAt));
  // organization 插件允许一行多角色（逗号连接，同 findImpersonationTarget 口径）
  const allowedRoleSet = new Set(allowedRoles);

  if (createdBy) {
    const member = members.find((row) => {
      if (row.userId !== createdBy) return false;
      for (const name of roleNames(row.role)) {
        if (allowedRoleSet.has(name)) return true;
      }
      return false;
    });
    return member
      ? { status: "ok", userId: member.userId, role: member.role }
      : { status: "member-required" };
  }
  for (const expected of allowedRoles) {
    const member = members.find((row) => roleNames(row.role).has(expected));
    if (member) return { status: "ok", userId: member.userId, role: member.role };
  }
  return { status: "member-required" };
}

/**
 * 列出某归属的启用中插件 Key ID（A-48：逐行走官方 updateApiKey 吊销的前置查询）。
 * @param referenceId - 归属 ID（userId 或 orgId）
 * @param configId - 插件配置 ID（default / organization）
 * @returns 启用中的 Key 行 ID 列表
 */
export async function listEnabledPluginApiKeyIds(
  referenceId: string,
  configId: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: apikey.id })
    .from(apikey)
    .where(
      and(
        eq(apikey.referenceId, referenceId),
        eq(apikey.configId, configId),
        eq(apikey.enabled, true),
      ),
    );
  return rows.map((row) => row.id);
}

/** 插件 Key 失效范围（`createdBy` 比对 metadata JSON 中的签发人） */
export interface PluginApiKeyFilter {
  /** 插件配置 ID */
  configId: string;
  /** 归属 ID（user 配置为 userId；organization 配置为 orgId）；缺省不限定 */
  referenceId?: string;
  /** metadata.createdBy；缺省不限定 */
  createdBy?: string;
}

/**
 * 批量失效插件 Key（A-48：用户禁用/删除、组织删除、成员移除级联）。
 *
 * 官方 `updateApiKey` 要求调用者仍是具备 `apiKey:update` 的组织成员，级联场景下该
 * 前提不成立，故走 DAL 直写（同 `src/data/users.ts` revokeUserCredentials 先例）。
 * @param filter - 失效范围
 * @returns 实际失效行数
 */
export async function disablePluginApiKeys(filter: PluginApiKeyFilter): Promise<number> {
  const conditions = [eq(apikey.configId, filter.configId), eq(apikey.enabled, true)];
  if (filter.referenceId) {
    conditions.push(eq(apikey.referenceId, filter.referenceId));
  }
  const rows = await db
    .select({ id: apikey.id, metadata: apikey.metadata })
    .from(apikey)
    .where(and(...conditions));
  const ids = (
    filter.createdBy
      ? rows.filter((row) => readApiKeyCreatedBy(row.metadata) === filter.createdBy)
      : rows
  ).map((row) => row.id);
  if (ids.length === 0) return 0;
  const updated = await db
    .update(apikey)
    .set({ enabled: false, updatedAt: new Date() })
    .where(inArray(apikey.id, ids))
    .returning({ id: apikey.id });
  return updated.length;
}

/**
 * 吊销某用户的全部 legacy Key（A-48：用户禁用 / 删除级联）。
 * @param userId - 用户 ID
 * @returns 吊销行数
 */
export async function revokeApiKeysByUser(userId: string): Promise<number> {
  const rows = await db
    .update(apiKeys)
    .set({ status: "revoked", revokedAt: new Date() })
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.status, "active")))
    .returning({ id: apiKeys.id });
  return rows.length;
}

/**
 * 删除某用户的全部 API Key 行（A-48 级联：账号删除后 Key 必须不可用且不残留）。
 *
 * 覆盖插件表（`apikey.reference_id`）与 legacy 表（`api_keys.user_id`）；
 * better-auth deleteUser 不级联插件表，故由 `user.deleteUser.afterDelete` 钩子调用。
 *
 * @param userId - 已删除用户 ID
 * @returns 删除行数（两表合计）
 */
export async function deleteApiKeysByUser(userId: string): Promise<number> {
  const [pluginRows, legacyRows] = await Promise.all([
    db.delete(apikey).where(eq(apikey.referenceId, userId)).returning({ id: apikey.id }),
    db.delete(apiKeys).where(eq(apiKeys.userId, userId)).returning({ id: apiKeys.id }),
  ]);
  return pluginRows.length + legacyRows.length;
}

/** 官方端点吊销单个用户级插件 Key（越权/不可用时返回 false，由调用方降级 DAL 直写） */
async function revokePluginKeyViaOfficial(keyId: string, userId: string): Promise<boolean> {
  const { auth } = await import("@/lib/auth");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- better-auth 插件的 updateApiKey 端点未导出类型，官方 API 面收窄
  const api = auth.api as unknown as {
    updateApiKey?: (args: {
      body: { keyId: string; userId: string; enabled: boolean };
    }) => Promise<unknown>;
  };
  if (!api.updateApiKey) return false;
  try {
    await api.updateApiKey({ body: { keyId, userId, enabled: false } });
    return true;
  } catch (error) {
    console.warn("[api-keys] 官方端点吊销失败，降级 DAL 直写", { keyId, message: String(error) });
    return false;
  }
}
