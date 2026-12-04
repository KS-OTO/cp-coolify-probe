/**
 * API Keys oRPC Procedure 实现（契约 §7.2.6）。
 *
 * 安全红线（契约 §11 红线 1）：DTO 永不包含 keyHash / 明文 Key；
 * 明文仅在 create 时返回一次（复制即弃）。越权/不存在统一 404 模糊。
 *
 * A-15/A-26 收敛后的读写口径（详见 `src/data/api-keys.ts` 文件头）：
 * - **写**：`create` 经服务端 `auth.api.createApiKey` 落插件表 `apikey`（唯一事实源），
 *   Key 自带创建者权限子集与 per-Key 限流参数；legacy `api_keys` 写路径已停用；
 * - **读**：`list` / `adminList` 合并插件表与 legacy 表（A-26 只读双读窗口）；
 *   `adminList` 也返回 `configId='organization'` 的组织 Key（§9.1-4：直接修复而非隐藏）；
 * - **收敛**：`authType='api-key'` 时按 Key 声明的权限子集二次校验
 *   （{@linkcode assertKeyScope}）——子集已声明且缺失该权限点即 403。
 *
 * DAL 采用 handler 内动态 import（沿用 users.ts 范式）：与 middlewares /
 * config 一致的延迟加载，避免 procedure 模块与 DB 链静态耦合（测试友好，
 * 同 src/lib/auth/config.ts 中 loadOAuthProviders 的说明）。
 */
import { implement, ORPCError } from "@orpc/server";

import { compareApiKeyOrder } from "@/data/api-keys-sort";
import { keyAllowsPermission } from "@/lib/auth/api-key-server-plugin";
import { hasPermission } from "@/lib/auth/permissions";
import type { Context } from "@/server/context";
import { apiKeysContract } from "@/server/contracts/api-keys";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import {
  auditWriteMiddleware,
  authMiddleware,
  requireAuthMiddleware,
  requirePermission,
} from "@/server/middlewares";

/** Key 生命周期档位（天）——与 `buildApiKeyServerPlugin()` 的 min/max 必须一致 */
const MIN_EXPIRES_DAYS = 90;
const MAX_EXPIRES_DAYS = 365;

/** API Key DTO → 契约输出（Date → ISO 字符串；不含 keyHash 与明文） */
function toApiKeyOutput(key: {
  id: string;
  name: string;
  prefix: string;
  status: "active" | "revoked";
  createdVia: "manual" | "api";
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  revokedAt: Date | null;
}) {
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    status: key.status,
    createdVia: key.createdVia,
    lastUsedAt: key.lastUsedAt ? key.lastUsedAt.toISOString() : null,
    expiresAt: key.expiresAt ? key.expiresAt.toISOString() : null,
    createdAt: key.createdAt.toISOString(),
    revokedAt: key.revokedAt ? key.revokedAt.toISOString() : null,
  };
}

/**
 * 契约 `expiresAt`（ISO 日期）→ 过期时间点。
 *
 * 未传 = 服务端默认 90 天（插件 `defaultExpiresIn`）；传入时必须落在 90~365 天档位
 * 区间——显式 400 而非等插件抛 EXPIRES_IN_IS_TOO_SMALL，避免错误语义漂移。
 *
 * @param isoDate - `YYYY-MM-DD` 或 undefined
 * @returns 过期时间点；未传返回 undefined（交由服务端默认档）
 * @throws ORPCError 400 日期不可解析或超出档位区间
 */
function resolveExpiresAt(isoDate: string | undefined): Date | undefined {
  if (!isoDate) return undefined;
  const parsed = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new ORPCError("BAD_REQUEST", { message: "过期时间无效" });
  }
  const days = (parsed.getTime() - Date.now()) / 86_400_000;
  if (days < MIN_EXPIRES_DAYS || days > MAX_EXPIRES_DAYS) {
    throw new ORPCError("BAD_REQUEST", {
      message: `过期时间需在 ${MIN_EXPIRES_DAYS}~${MAX_EXPIRES_DAYS} 天之间`,
    });
  }
  return parsed;
}

/**
 * Key 权限子集守卫（A-15 读路径二次收敛，Phase 7 统一语义）。
 *
 * `keyPermissions` 由 `authMiddleware` 从 `resolveApiKeyActor` / `verifyApiKeyForRequest`
 * 的主体透传。语义与 {@linkcode keyAllowsPermission} 一致：未声明子集（`null`）同样
 * 拒绝——仅显式 `["*"]` 或同资源同名权限点放行。
 *
 * @param context - oRPC 上下文
 * @param permission - 需要的权限点（与 `requirePermission` 同值）
 * @throws ORPCError 403 子集未声明或不含该权限点
 */
export function assertKeyScope(context: Context, permission: string): void {
  if (context.authType !== "api-key") return;
  // W3 契约扩展（keyPermissions）落地前的读取面；未落地即 undefined
  const holder = context as { keyPermissions?: Record<string, string[]> | null };
  if (!keyAllowsPermission(holder.keyPermissions, permission)) {
    throw new ORPCError("FORBIDDEN", { message: "API Key 权限不足" });
  }
}

/** 创建失败分类守卫（duck typing：DAL 动态装载，避免跨模块 instanceof 失效） */
function isCreateError(error: unknown): error is { code: string; message: string } {
  return error instanceof Error && error.name === "ApiKeyCreateError" && "code" in error;
}

/** API Keys 契约实现基座（注入 context + 认证中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(apiKeysContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * API Keys 契约实现。
 *
 * list / create / revoke 仅需登录（requireAuthMiddleware）；
 * revoke 额外放行拥有 `api-keys.revoke` 权限点的用户（契约 §7.2.6 本人/权限双路径）；
 * adminList 要求 `api-keys.view`。
 */
export const apiKeys = impl.router({
  list: proc.list.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const { listApiKeysByUser, listOrganizationApiKeysByCreator, listPluginApiKeysByUser } =
      await import("@/data/api-keys");
    // 契约白名单 → DAL 排序描述（缺省 createdAt desc 由 zod default 兜底）
    const sort = {
      field: input.sortBy ?? "createdAt",
      direction: input.sortDirection ?? "desc",
    } as const;
    // 单一事实源 = 插件表；legacy 行在 A-26 双读窗口内一并列出（迁移后自然清空）。
    // Phase 7：组织 Key 按签发人聚合并入「我的 Key」（便于成员吊销自己签发的组织凭证）
    const [pluginRows, organizationRows, legacyRows] = await Promise.all([
      listPluginApiKeysByUser(context.user!.id, undefined, sort),
      listOrganizationApiKeysByCreator(context.user!.id, undefined, sort),
      listApiKeysByUser(context.user!.id, sort),
    ]);
    return [...pluginRows, ...organizationRows, ...legacyRows]
      .toSorted((a, b) => compareApiKeyOrder(a, b, sort))
      .map(toApiKeyOutput);
  }),

  create: proc.create.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const { createApiKey } = await import("@/data/api-keys");
    // #137：会话操作=manual，API Key 认证自助创建=api
    const createdVia = context.authType === "api-key" ? "api" : "manual";
    assertKeyScope(context, "api-keys.create");
    // 组织级 API Key 冻结：REST 与 UI 统一拒绝，避免契约/实现不一致。
    if (input.configId === "organization" || input.organizationId !== undefined) {
      throw new errorFactories.FORBIDDEN({ message: "组织 API Key 已暂停发放" });
    }
    try {
      const result = await createApiKey({
        userId: context.user!.id,
        name: input.name,
        ...(() => {
          const resolved = resolveExpiresAt(input.expiresAt);
          return resolved !== undefined ? { expiresAt: resolved } : {};
        })(),
        createdVia,
        ...(input.configId !== undefined ? { configId: input.configId } : {}),
        ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
      });
      return { key: toApiKeyOutput(result.key), plaintext: result.plaintext };
    } catch (error) {
      if (!isCreateError(error)) throw error;
      if (error.code === "INVALID_INPUT") {
        throw new errorFactories.BAD_REQUEST({ message: error.message });
      }
      if (error.code === "FORBIDDEN") {
        throw new errorFactories.FORBIDDEN({ message: error.message });
      }
      throw new errorFactories.INTERNAL_ERROR({ message: error.message });
    }
  }),

  revoke: proc.revoke.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const { getApiKeyById, revokeApiKey } = await import("@/data/api-keys");
    const userId = context.user!.id;
    const canRevokeAny = await hasPermission(context.user!.role, "api-keys.revoke");
    assertKeyScope(context, "api-keys.revoke");
    if (!canRevokeAny) {
      // 非管理员：仅本人可吊销；他人/不存在 → 404 模糊（不泄露资源存在性）
      const key = await getApiKeyById(input.id, userId);
      if (!key) {
        throw new errorFactories.NOT_FOUND({ message: "API Key 不存在" });
      }
    }
    // 已吊销 / 不存在 → 同样 404 模糊；本人 Key 优先走官方端点（A-48 单源）
    const revoked = await revokeApiKey(input.id, canRevokeAny ? undefined : userId);
    if (!revoked) {
      throw new errorFactories.NOT_FOUND({ message: "API Key 不存在" });
    }
    return { id: input.id, revoked: true };
  }),

  /** #135：删除已吊销 Key（本人/权限双路径，404 模糊） */
  delete: proc.delete.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const [{ deleteRevokedApiKey }, canDeleteAny] = await Promise.all([
      import("@/data/api-keys"),
      hasPermission(context.user!.role, "api-keys.revoke"),
    ]);
    assertKeyScope(context, "api-keys.revoke");
    if (!canDeleteAny) {
      // 非特权：仅本人已吊销 Key 可删；他人/未吊销/不存在 → 404 模糊
      const deleted = await deleteRevokedApiKey(input.id, context.user!.id);
      if (!deleted) {
        throw new errorFactories.NOT_FOUND({ message: "API Key 不存在" });
      }
      return;
    }
    const deleted = await deleteRevokedApiKey(input.id);
    if (!deleted) {
      throw new errorFactories.NOT_FOUND({ message: "API Key 不存在" });
    }
    return;
  }),

  adminList: proc.adminList.use(requirePermission()).handler(async ({ input, context }) => {
    // 合并视图（A-15/A-26）：DAL 只投影安全字段（keyHash / 摘要 / 明文不进 DTO）；
    // 插件表 default 与 organization 配置都在列——§9.1-4 要求组织 Key 直接修复而非隐藏，
    // 管理台必须可见可吊销；legacy 行在双读窗口内一并展示，迁移完成后自然清空。
    // 搜索与分页在 DAL 内完成（扫描窗口 500 行/表，超出由 capped 标记）。
    assertKeyScope(context, "api-keys.view");
    const { pageApiKeysForAdmin } = await import("@/data/api-keys");
    const page = await pageApiKeysForAdmin({
      page: input.page,
      pageSize: input.pageSize,
      search: input.search ?? null,
    });
    return {
      items: page.items.map((row) => ({
        ...toApiKeyOutput(row),
        configId: row.configId,
        referenceId: row.referenceId,
        createdBy: row.createdBy,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        owner: row.owner,
      })),
      total: page.total,
      capped: page.capped,
    };
  }),
});
