/**
 * OAuth 登录判定状态机（契约 v2.2 §3.1）。
 *
 * 纯函数 + 依赖注入：规则查询/角色目录/用户定位均经 deps 注入，
 * 便于表驱动单测（oauth-login.test.ts U1-01~22）与生产装配（oauth-hooks.ts）。
 *
 * 判定语义（与契约一致）：
 * - supports_roles=true：任一外部角色命中 denied 即拒（C12）；全无规则默认拒绝；
 *   allowed 映射本地角色；本地角色不存在/禁用 fail-closed
 * - supports_roles=false：default_local_role 兜底；缺失/不在目录 → OAUTH_PROVIDER_CONFIG_INVALID
 * - banned/DELETED → USER_DISABLED（P0-2 防 OAuth 复活）
 * - 唯一字段冲突（duplicate_policy=reject）→ ACCOUNT_CONFLICT；空 unique_fields 视为配置非法（P0-4）
 * - 依赖查询异常 → fail-closed 拒绝（allow=false）：按查询点归具体码
 *   （规则查询 → OAUTH_ROLE_NOT_CONFIGURED；用户定位 → USER_DISABLED；
 *   角色目录 → ROLE_NOT_FOUND/OAUTH_PROVIDER_CONFIG_INVALID），
 *   拒绝码原样入审计（真实原因仅审计可见，客户端只见 LOGIN_DENIED）
 *
 * @remarks
 * - 输出禁止出现值为 undefined 的键（消费方 spread 合并会覆盖 provider 原始值）
 * - 本模块不 import "@/data/*"（避免与 DB 链耦合，测试友好）
 */

/** 外部角色规则（oauth_provider_roles 行） */
export interface OAuthRoleRule {
  access: "allowed" | "denied";
  mappedRole: string;
}

/** 角色目录条目（roles 行） */
export interface OAuthRoleEntry {
  name: string;
  enabled: boolean;
}

/** 已绑定用户（accounts 命中） */
export interface OAuthBoundUser {
  id: string;
  banned: boolean;
}

/** 唯一字段命中的用户 */
export interface OAuthUniqueUser {
  id: string;
  banned: boolean;
}

/** 判定依赖（生产装配见 oauth-hooks.ts） */
export interface OAuthRuleDeps {
  /** 查询外部角色规则（无规则返回 null） */
  findRule: (providerId: string, externalRole: string) => Promise<OAuthRoleRule | null>;
  /** 查询角色目录（不存在返回 null） */
  getRole: (name: string) => Promise<OAuthRoleEntry | null>;
  /** 按 provider + accountId（sub）查已绑定用户（未绑定返回 null） */
  findBoundUser: (providerId: string, accountId: string) => Promise<OAuthBoundUser | null>;
  /**
   * 按唯一字段查已有用户（未命中返回 null；id 字段须限定 providerId 防跨源误判）。
   *
   * A-58 联动：合法枚举收敛为 `"email" | "id"`——`users.phone` 列由 W6 删除，
   * phone 不再是可解析的唯一字段。
   */
  findUserByUniqueField: (
    field: "email" | "id",
    value: string,
    providerId?: string,
  ) => Promise<OAuthUniqueUser | null>;
}

/** 判定入参（provider 配置 + userinfo profile） */
export interface OAuthProviderDecisionInput {
  providerId: string;
  supportsRoles: boolean;
  /** v2.2.5：外部角色来源（none 等价 supportsRoles=false 走默认角色） */
  roleClaim: "roles" | "type" | "none";
  defaultLocalRole: string | null;
  /** 唯一字段候选：email / id（A-58：phone 收敛为「无效字段」——legacy 行跳过 + 告警） */
  uniqueFields: string[];
  /** MVP 仅 reject */
  duplicatePolicy: "reject";
  profile: {
    email?: string | null;
    /** OAuth account id（sub）。A-58：phone 已废弃（列删除），profile 不再承载 */
    id?: string | null;
    /** 外部角色 claim（Casdoor userinfo roles 数组；role_claim=type 时为 [type]） */
    roles?: string[] | null;
  };
}

/** 拒绝码（契约 §4.5 登录类；OAUTH_PROVISIONING_DISABLED=A-21 建号开关审计码） */
export type OAuthDenyCode =
  | "OAUTH_ROLE_DENIED"
  | "OAUTH_ROLE_NOT_CONFIGURED"
  | "OAUTH_PROVIDER_CONFIG_INVALID"
  | "OAUTH_PROVIDER_CONFIG_MISSING"
  | "OAUTH_PROVISIONING_DISABLED"
  | "ROLE_DISABLED"
  | "ROLE_NOT_FOUND"
  | "ACCOUNT_CONFLICT"
  | "USER_DISABLED";

/**
 * 判定输出（allow=true 携带写回字段）
 */
export type OAuthLoginDecision =
  | { allow: true; localRole: string; externalRole: string | null }
  | { allow: false; code: OAuthDenyCode };

/** 唯一字段候选（uniqueFieldValue 解析用） */

/** 已绑定用户检查（P0-2：banned/DELETED 防 OAuth 复活；查询异常 fail-closed） */
async function checkBoundUser(
  providerId: string,
  profileId: string | null | undefined,
  deps: OAuthRuleDeps,
): Promise<{ boundUserId: string | null; deny: OAuthDenyCode | null }> {
  if (!profileId) return { boundUserId: null, deny: null };
  let bound: OAuthBoundUser | null;
  try {
    bound = await deps.findBoundUser(providerId, profileId);
  } catch {
    return { boundUserId: null, deny: "USER_DISABLED" };
  }
  if (bound?.banned) return { boundUserId: null, deny: "USER_DISABLED" };
  return { boundUserId: bound?.id ?? null, deny: null };
}

/** 解析唯一字段值（不支持的字段返回 null 表示配置非法；A-58：phone 不再是合法枚举） */
function uniqueFieldValue(
  field: string,
  profile: OAuthProviderDecisionInput["profile"],
): { value: string; field: "email" | "id" } | { invalid: true } | null {
  if (field === "email") return profile.email ? { value: profile.email, field } : null;
  if (field === "id") return profile.id ? { value: profile.id, field } : null;
  return { invalid: true };
}

/** 唯一字段冲突检查（P0-4：隐式关联已关，此为唯一合并路径；查询异常 fail-closed） */
async function checkUniqueFields(
  uniqueFields: string[],
  profile: OAuthProviderDecisionInput["profile"],
  boundUserId: string | null,
  providerId: string,
  deps: OAuthRuleDeps,
): Promise<OAuthDenyCode | null> {
  if (uniqueFields.length === 0) return "OAUTH_PROVIDER_CONFIG_INVALID";
  for (const field of uniqueFields) {
    // A-58 联动（Main 指令）：users.phone 列由 W6 删除，phone 不再是合法唯一
    // 字段。存量 DB 配置含 phone → **跳过 + 告警**（不因旧配置锁死存量登录，
    // 配置修复归 W6 数据面）；其余未知字段维持 fail-closed（INVALID）。
    if (field === "phone") {
      console.warn(
        `[oauth-login] provider "${providerId}" uniqueFields 含已废弃字段 phone（A-58 列删除），已跳过；请清理 oauth_providers 配置`,
      );
      continue;
    }
    const code = await checkSingleUniqueField(field, profile, boundUserId, providerId, deps);
    if (code) return code;
  }
  return null;
}

/** 单字段冲突判定（null=无冲突/无值跳过） */
async function checkSingleUniqueField(
  field: string,
  profile: OAuthProviderDecisionInput["profile"],
  boundUserId: string | null,
  providerId: string,
  deps: OAuthRuleDeps,
): Promise<OAuthDenyCode | null> {
  const resolved = uniqueFieldValue(field, profile);
  if (resolved && "invalid" in resolved) return "OAUTH_PROVIDER_CONFIG_INVALID";
  if (!resolved) return null; // 该字段无值不检查
  let hit: OAuthUniqueUser | null;
  try {
    // OCR-H6：id 字段按 providerId 限定（accounts 唯一索引为 provider_id+account_id，
    // 跨 provider 同 sub 不得误判为冲突目标）
    hit = await deps.findUserByUniqueField(resolved.field, resolved.value, providerId);
  } catch {
    return "USER_DISABLED"; // 查询异常 fail-closed
  }
  if (!hit) return null;
  if (hit.banned) return "USER_DISABLED"; // 冲突目标是被删/禁用用户 → 拒绝（防复活/混淆）
  return hit.id !== boundUserId ? "ACCOUNT_CONFLICT" : null;
}

/**
 * 本地角色检查（enabled/存在性，fail-closed）。
 */
async function checkLocalRole(
  localRole: string,
  supportsRoles: boolean,
  deps: OAuthRuleDeps,
): Promise<OAuthDenyCode | null> {
  let roleEntry: OAuthRoleEntry | null;
  try {
    roleEntry = await deps.getRole(localRole);
  } catch {
    return supportsRoles ? "ROLE_NOT_FOUND" : "OAUTH_PROVIDER_CONFIG_INVALID";
  }
  if (!roleEntry) {
    return supportsRoles ? "ROLE_NOT_FOUND" : "OAUTH_PROVIDER_CONFIG_INVALID";
  }
  if (!roleEntry.enabled) return "ROLE_DISABLED";
  return null;
}

/**
 * 判定外部角色规则（supports_roles=true 路径）。
 *
 * C12：**两遍扫描**——第一遍找 denied（任一命中即拒，防止同集合 allowed 绕过）；
 * 第二遍取首个 allowed 命中；均无规则 → 默认拒绝。
 */
async function resolveExternalRole(
  providerId: string,
  roles: string[],
  deps: OAuthRuleDeps,
): Promise<{ rule: OAuthRoleRule; externalRole: string } | OAuthDenyCode> {
  if (roles.length === 0) return "OAUTH_ROLE_NOT_CONFIGURED";
  try {
    // OCR-M1：单次批量查询 + 内存两遍扫描（C12 保持 denied 优先；异常统一 fail-closed，
    // 避免第二遍未包裹导致原始异常绕过拒绝路径）
    const rules = await Promise.all(
      roles.map(async (externalRole) => ({
        externalRole,
        rule: await deps.findRule(providerId, externalRole),
      })),
    );
    let anyRuleMatched = false;
    for (const { rule } of rules) {
      if (!rule) continue;
      anyRuleMatched = true;
      if (rule.access === "denied") return "OAUTH_ROLE_DENIED";
    }
    if (!anyRuleMatched) return "OAUTH_ROLE_NOT_CONFIGURED";
    for (const { externalRole, rule } of rules) {
      if (rule?.access === "allowed") return { rule, externalRole };
    }
    return "OAUTH_ROLE_NOT_CONFIGURED";
  } catch {
    // 规则查询异常 → fail-closed（归入默认拒绝语义）
    return "OAUTH_ROLE_NOT_CONFIGURED";
  }
}

/**
 * OAuth 登录判定状态机（契约 §3.1 步骤 0-4）。
 *
 * @param input - provider 配置 + userinfo
 * @param deps - 注入式查询
 * @returns 判定结果（allow=true 携带写回字段）
 */
export async function resolveOAuthLoginDecision(
  input: OAuthProviderDecisionInput,
  deps: OAuthRuleDeps,
): Promise<OAuthLoginDecision> {
  const { providerId, supportsRoles, roleClaim, defaultLocalRole, uniqueFields, profile } = input;

  // ── 1. 角色判定 ─────────────────────────────────────────────
  let localRole: string;
  let externalRole: string | null;
  // v2.2.5：roleClaim=none 等价无角色源（走默认角色路径）
  const hasRoleDimension = supportsRoles && roleClaim !== "none";
  if (hasRoleDimension) {
    const roles = profile.roles ?? [];
    const resolved = await resolveExternalRole(providerId, roles, deps);
    if (typeof resolved === "string") return { allow: false, code: resolved };
    localRole = resolved.rule.mappedRole;
    externalRole = resolved.externalRole;
  } else {
    if (!defaultLocalRole) return { allow: false, code: "OAUTH_PROVIDER_CONFIG_INVALID" };
    localRole = defaultLocalRole;
    externalRole = null;
  }

  // ── 2. 本地角色 enabled / 存在性（fail-closed） ─────────────
  const roleError = await checkLocalRole(localRole, hasRoleDimension, deps);
  if (roleError) return { allow: false, code: roleError };

  // ── 3. banned/DELETED 检查（P0-2：防 OAuth 复活） ───────────
  const { boundUserId, deny: boundDeny } = await checkBoundUser(providerId, profile.id, deps);
  if (boundDeny) return { allow: false, code: boundDeny };

  // ── 4. 唯一字段冲突检查（P0-4：隐式关联已关，此为唯一合并路径） ──
  const uniqueError = await checkUniqueFields(uniqueFields, profile, boundUserId, providerId, deps);
  if (uniqueError) return { allow: false, code: uniqueError };

  return { allow: true, localRole, externalRole };
}
