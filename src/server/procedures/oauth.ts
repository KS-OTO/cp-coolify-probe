/**
 * OAuth Providers oRPC Procedure 实现（契约 §7.2.4）。
 *
 * 模式：`impl = implement(oauthContract).$context<Context>()`（router 基座，无中间件）+ `proc = proc.use(authMiddleware).use(auditWriteMiddleware)`（叶子基座，#128）
 * 返回的 implementer 中，每个 contract procedure 键是 ProcedureImplementer，
 * 可 `.use(requirePermission(...)).handler(...)` 链式实现。
 * publicList 为公开端点：仅 authMiddleware，不挂 requirePermission。
 */
import { implement } from "@orpc/server";

import type { createOAuthProvider, updateOAuthProvider } from "@/data/oauth-providers";
import { contractInput } from "@/lib/contract/input";
import type { Context } from "@/server/context";
import { oauthContract } from "@/server/contracts/oauth";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** 提供方 DTO → 契约列表输出（clientId 脱敏为前 4 字符 + ***；secret 只写不回显） */
function toOAuthProviderOutput(provider: {
  id: string;
  providerId: string;
  name: string;
  type: "oidc" | "oauth2";
  clientId: string;
  enabled: boolean;
  sortOrder: number;
  icon: string | null;
}) {
  return {
    id: provider.id,
    providerId: provider.providerId,
    name: provider.name,
    type: provider.type,
    clientIdMasked: provider.clientId.slice(0, 4) + "***",
    enabled: provider.enabled,
    sortOrder: provider.sortOrder,
    icon: provider.icon,
  };
}

/** OAuth 契约实现基座（注入 context + 认证中间件） */
/** v2.2（P1-5）：合并现有判定配置后校验条件必填 + 目录校验 */
/** 条件必填校验：supports_roles=false 且 default_local_role 缺失 → 400 */
async function validateDefaultRoleRequired(
  nextSupportsRoles: boolean,
  nextDefaultLocalRole: string | null,
): Promise<void> {
  if (!nextSupportsRoles && !nextDefaultLocalRole) {
    throw new errorFactories.BAD_REQUEST({
      message: "不支持角色的源必须配置默认本地角色（defaultLocalRole）",
    });
  }
}

/** 目录校验：default_local_role 取值须在角色目录（契约 §2.3） */
async function validateDefaultRoleInCatalog(defaultLocalRole: string): Promise<void> {
  const { getRoleByName } = await import("@/data/roles");
  if (!(await getRoleByName(defaultLocalRole))) {
    throw new errorFactories.BAD_REQUEST({ message: "默认本地角色不存在于角色目录" });
  }
}

/** v2.2（P1-5）：合并现有判定配置后校验条件必填 + 目录校验 */
async function validateDecisionConfig(
  providerId: string,
  input: {
    supportsRoles?: boolean;
    roleClaim?: "roles" | "type" | "none";
    defaultLocalRole?: string;
  },
  getDecisionConfig: typeof import("@/data/oauth-providers").getProviderDecisionConfig,
): Promise<void> {
  const decision = await getDecisionConfig(providerId);
  const nextSupportsRoles = input.supportsRoles ?? decision?.supportsRoles ?? false;
  const nextDefaultLocalRole = input.defaultLocalRole ?? decision?.defaultLocalRole ?? null;
  await validateDefaultRoleRequired(nextSupportsRoles, nextDefaultLocalRole);
  if (input.defaultLocalRole !== undefined) {
    await validateDefaultRoleInCatalog(input.defaultLocalRole);
  }
}

/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(oauthContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * 构建 OAuth 创建入参（默认值归一化）。
 *
 * @param input - 创建入参（zod 已校验）
 * @returns 创建字段对象
 */
function buildOAuthCreateInput(
  input: Record<string, unknown>,
): Parameters<typeof createOAuthProvider>[0] {
  const defaults: Record<string, unknown> = {
    clientSecret: "",
    discoveryUrl: null,
    authorizationUrl: null,
    tokenUrl: null,
    userinfoUrl: null,
    scopes: [],
    pkce: true,
    enabled: false,
    icon: null,
    sortOrder: 0,
    // v2.2：supportsRoles 为必填显式声明（schema 保证存在）；此处兜底对齐 DB 默认值
    supportsRoles: false,
    roleClaim: "roles",
    defaultLocalRole: null,
    uniqueFields: ["email"],
    duplicatePolicy: "reject",
  };
  const typed = contractInput<{
    providerId: string;
    name: string;
    type: "oidc" | "oauth2";
    clientId: string;
  }>(input);
  const result: Parameters<typeof createOAuthProvider>[0] = {
    providerId: typed.providerId,
    name: typed.name,
    type: typed.type,
    clientId: typed.clientId,
    clientSecret: "",
  };
  for (const [field, fallback] of Object.entries(defaults)) {
    Reflect.set(result, field, input[field] ?? fallback);
  }
  return result;
}

/** v2.2 角色能力字段（部分更新透传，updateOAuthProvider 类型外增量） */
type OAuthRoleConfigFields = {
  supportsRoles?: boolean;
  roleClaim?: "roles" | "type" | "none";
  defaultLocalRole?: string;
  uniqueFields?: Array<"email" | "id">;
  duplicatePolicy?: "reject";
};

/**
 * 构建 OAuth 提供方更新字段（exactOptionalPropertyTypes 下条件赋值；
 * clientSecret 留空 = 不变，契约 §7.2.4）。
 *
 * @param input - 更新入参（zod 已校验）
 * @returns 更新字段对象（可能为空）
 */
function buildOAuthUpdates(
  input: Record<string, unknown>,
): Parameters<typeof updateOAuthProvider>[1] & OAuthRoleConfigFields {
  const updates: Parameters<typeof updateOAuthProvider>[1] & OAuthRoleConfigFields = {};
  const fields = [
    "name",
    "type",
    "clientId",
    "clientSecret",
    "discoveryUrl",
    "authorizationUrl",
    "tokenUrl",
    "userinfoUrl",
    "scopes",
    "pkce",
    "enabled",
    "icon",
    "sortOrder",
    "supportsRoles",
    "roleClaim",
    "defaultLocalRole",
    "uniqueFields",
    "duplicatePolicy",
  ] as const;
  for (const field of fields) {
    const value = input[field];
    if (field === "clientSecret") {
      if (typeof value === "string" && value) updates.clientSecret = value;
      continue;
    }
    if (value !== undefined) {
      Reflect.set(updates, field, value);
    }
  }
  return updates;
}

/**
 * OAuth 角色规则行 → 契约输出（Date → ISO 字符串）。
 */
function toOAuthRoleRuleOutput(rule: {
  id: string;
  providerId: string;
  externalRole: string;
  access: "allowed" | "denied";
  mappedRole: string;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: rule.id,
    providerId: rule.providerId,
    externalRole: rule.externalRole,
    access: rule.access,
    mappedRole: rule.mappedRole,
    note: rule.note,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

/**
 * OAuth 角色规则域前置校验（契约 §4.1）：提供方不存在 → 404（模糊）。
 *
 * @returns 提供方判定配置（含 supportsRoles）
 */
async function requireOAuthRoleProvider(providerId: string) {
  const { getProviderDecisionConfig } = await import("@/data/oauth-providers");
  const config = await getProviderDecisionConfig(providerId);
  if (!config) {
    throw new errorFactories.NOT_FOUND({ message: "提供方不存在" });
  }
  return config;
}

/**
 * OAuth 契约实现（各 procedure 按权限点叠加中间件；publicList 公开）。
 */
export const oauth = impl.router({
  list: proc.list.use(requirePermission()).handler(async () => {
    const { listOAuthProviders } = await import("@/data/oauth-providers");
    const providers = await listOAuthProviders();
    return providers.map(toOAuthProviderOutput);
  }),

  getByProviderId: proc.getByProviderId.use(requirePermission()).handler(async ({ input }) => {
    // W13-c 收口：编辑表单全量回填 + 角色规则页 supportsRoles 判定的数据源。
    // OAuthProviderDTO 本身无明文 secret（仅 clientSecretMasked），可直接输出。
    const { getOAuthProviderByProviderId } = await import("@/data/oauth-providers");
    const provider = await getOAuthProviderByProviderId(input.providerId);
    if (!provider) {
      throw new errorFactories.NOT_FOUND({ message: "OAuth 提供方不存在" });
    }
    return {
      ...provider,
      createdAt: provider.createdAt.toISOString(),
      updatedAt: provider.updatedAt.toISOString(),
    };
  }),

  create: proc.create.use(requirePermission()).handler(async ({ input }) => {
    const { createOAuthProvider } = await import("@/data/oauth-providers");
    // v2.2：default_local_role 取值须在角色目录（创建时校验，契约 §2.3）
    if (input.defaultLocalRole) {
      const { getRoleByName } = await import("@/data/roles");
      if (!(await getRoleByName(input.defaultLocalRole))) {
        throw new errorFactories.BAD_REQUEST({ message: "默认本地角色不存在于角色目录" });
      }
    }
    try {
      const created = await createOAuthProvider(buildOAuthCreateInput(input));
      return toOAuthProviderOutput(created);
    } catch (error) {
      if (error instanceof Error && error.message.includes("unique")) {
        throw new errorFactories.CONFLICT({ message: "提供方标识已存在" });
      }
      throw error;
    }
  }),

  update: proc.update.use(requirePermission()).handler(async ({ input }) => {
    const { getOAuthProviderById, updateOAuthProvider, getProviderDecisionConfig } =
      await import("@/data/oauth-providers");
    const existing = await getOAuthProviderById(input.id);
    if (!existing) {
      throw new errorFactories.NOT_FOUND({ message: "提供方不存在" });
    }

    // 逐字段条件赋值：exactOptionalPropertyTypes 下不显式写 undefined；
    // clientSecret 留空 = 不变（契约 §7.2.4）。
    const updates = buildOAuthUpdates(input);

    if (Object.keys(updates).length === 0) {
      return toOAuthProviderOutput(existing);
    }

    // OCR-M1：仅角色相关字段变更时才做合并配置校验（避免无关编辑如启停/改名
    // 被存量脏配置阻塞，且省一次无条件 DB 查询）
    const roleKeys = ["supportsRoles", "roleClaim", "defaultLocalRole"] as const;
    if (roleKeys.some((key) => key in input)) {
      await validateDecisionConfig(
        existing.providerId,
        contractInput<{
          supportsRoles?: boolean;
          roleClaim?: "roles" | "type" | "none";
          defaultLocalRole?: string;
        }>(input),
        getProviderDecisionConfig,
      );
    }

    const updated = await updateOAuthProvider(input.id, updates);
    return toOAuthProviderOutput(updated);
  }),

  delete: proc.delete.use(requirePermission()).handler(async ({ input }) => {
    const { deleteOAuthProvider, getOAuthProviderById } = await import("@/data/oauth-providers");
    const existing = await getOAuthProviderById(input.id);
    if (!existing) {
      throw new errorFactories.NOT_FOUND({ message: "提供方不存在" });
    }
    await deleteOAuthProvider(input.id);
  }),

  toggle: proc.toggle.use(requirePermission()).handler(async ({ input }) => {
    const { getOAuthProviderById, updateOAuthProvider } = await import("@/data/oauth-providers");
    const existing = await getOAuthProviderById(input.id);
    if (!existing) {
      throw new errorFactories.NOT_FOUND({ message: "提供方不存在" });
    }
    const updated = await updateOAuthProvider(input.id, { enabled: input.enabled });
    return toOAuthProviderOutput(updated);
  }),

  publicList: proc.publicList.handler(async () => {
    const { getPublicOAuthProviders } = await import("@/data/oauth-providers");
    const providers = await getPublicOAuthProviders();
    return providers.map((provider) => ({
      id: provider.providerId,
      name: provider.name,
      icon: provider.icon,
    }));
  }),

  // ── v2.2：OAuth 角色规则（契约 §4.1；list=oauth.view，其余 oauth.edit） ──

  rolesList: proc.rolesList.use(requirePermission()).handler(async ({ input }) => {
    await requireOAuthRoleProvider(input.providerId);
    const { listByProvider } = await import("@/data/oauth-role-rules");
    const rules = await listByProvider(input.providerId);
    return rules.map(toOAuthRoleRuleOutput);
  }),

  rolesSync: proc.rolesSync.use(requirePermission()).handler(async ({ input }) => {
    await requireOAuthRoleProvider(input.providerId);
    const { aggregateDiscoveredRoles, listByProvider } = await import("@/data/oauth-role-rules");
    const [discovered, rules] = await Promise.all([
      aggregateDiscoveredRoles(input.providerId),
      listByProvider(input.providerId),
    ]);
    // 契约 §4.1：sync 不自动写规则（红线 7）——对照规则返回未配置清单，人工确认
    const configured = rules.map((rule) => rule.externalRole);
    const configuredSet = new Set(configured);
    return {
      providerId: input.providerId,
      discoveredRoles: discovered,
      configuredRoles: configured,
      unconfiguredRoles: discovered.filter((externalRole) => !configuredSet.has(externalRole)),
    };
  }),

  rolesUpsert: proc.rolesUpsert.use(requirePermission()).handler(async ({ input }) => {
    const config = await requireOAuthRoleProvider(input.providerId);
    // 非角色源（supports_roles=false）不可配置规则（契约 §4.1 → 400 ROLE_RULES_NOT_SUPPORTED）
    if (!config.supportsRoles) {
      throw new errorFactories.BAD_REQUEST({ message: "该提供方不支持角色规则" });
    }
    // mapped_role 须存在于角色目录（精确匹配，契约 §4.1）
    const { getRoleByName } = await import("@/data/roles");
    if (!(await getRoleByName(input.mappedRole))) {
      throw new errorFactories.BAD_REQUEST({ message: "映射角色不存在于角色目录" });
    }
    const { upsertRule } = await import("@/data/oauth-role-rules");
    try {
      const rule = await upsertRule({
        providerId: input.providerId,
        externalRole: input.externalRole,
        access: input.access,
        mappedRole: input.mappedRole,
        note: input.note ?? null,
      });
      return toOAuthRoleRuleOutput(rule);
    } catch (error) {
      if (error instanceof Error && error.message.includes("unique")) {
        throw new errorFactories.CONFLICT({ message: "规则已存在" });
      }
      throw error;
    }
  }),

  rolesDelete: proc.rolesDelete.use(requirePermission()).handler(async ({ input }) => {
    await requireOAuthRoleProvider(input.providerId);
    const { listByProvider, deleteRule } = await import("@/data/oauth-role-rules");
    const rules = await listByProvider(input.providerId);
    const rule = rules.find((item) => item.externalRole === input.externalRole);
    if (!rule) {
      throw new errorFactories.NOT_FOUND({ message: "规则不存在" });
    }
    await deleteRule(rule.id);
  }),
});
