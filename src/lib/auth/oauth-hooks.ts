/**
 * OAuth 判定钩子装配（契约 v2.2.5 C16，终版机制）。
 *
 * genericOAuth 回调链路（源码实证 + 上线调试）：
 *   mapProfileToUser(profile)          ← 无 try/catch；抛错=401 JSON（不可用）
 *     → handleOAuthUserInfo(...)      ← try/catch；APIError → redirectOnError 302（模糊码）
 *       → createOAuthUser（新用户）→ databaseHooks.user.create.before（adapter 写入前）
 *       → createSession → databaseHooks.session.create.before（已绑定/新用户）
 *
 * v2.2.5 机制（无 ALS——上线实证 AsyncLocalStorage 在 hooks 上下文断裂）：
 * - `buildOAuthProfileCapture(providerId)`：mapProfileToUser 包装——按 role_claim 提取外部角色，
 *   新用户路径返回 { ...profile, oauthRoles: HMAC 签名载荷 }（input:false，进建号 data）；
 *   已绑定用户路径 INSERT oauth_login_attempts（原子消费通道）；**不直写 users 快照**
 *   （拒绝不污染快照，审查 P0 修缮）
 * - `oauthUserCreateBefore`：databaseHooks.user.create.before——data.oauthRoles 验签 →
 *   判定 → 拒绝抛模糊 APIError（→ 302）/ 通过注入 role/external_role/external_role_provider；
 *   无签名（email 注册等非 OAuth 路径）→ 放行
 * - `oauthSessionCreateBefore`：databaseHooks.session.create.before——按 userId → accounts →
 *   最近未消费 attempt → 判定 → 通过原子消费 + 写回 role/快照；拒绝消费 + 审计 + 抛错；
 *   无 attempt（email 登录等）→ 放行
 *
 * @remarks
 * - 判定依赖 DAL 经动态 import（与 audit-hooks.ts 既有模式一致，测试 mock 友好）
 * - 拒绝呈现：抛 APIError 沿 handleOAuthUserInfo catch → redirectOnError 302（onAPIError.errorURL）
 * - 真实错误码仅入审计（红线 5）
 * - A-21（P1）：OAuth 角色所有权三档策略（`OAUTH_ROLE_SYNC_STRATEGY`）——
 *   `idp-on-create`（默认）角色只在**建号**时按规则判定（白名单角色命中→提升，
 *   否则 provider 默认角色），此后登录**不再覆盖** users.role，平台管理员
 *   手工改角色持久生效；`idp` 保持旧行为（每次登录 IdP 权威写回）；
 *   `off` 完全不写角色/快照（准入判定仍按规则执行）。
 *   「禁止自动建号」开关 = allow_registration 经 signUpGuardUserCreateBefore
 *   汇合点生效（A-03），不在本策略维度内。
 */
import { APIError } from "better-auth";

import { readHookRequest } from "@/lib/auth/hook-path";
import { readHookPath } from "@/lib/auth/role-login-guard";
import { resolveClientIp } from "@/lib/net/client-ip";

import {
  resolveOAuthLoginDecision,
  type OAuthDenyCode,
  type OAuthProviderDecisionInput,
} from "./oauth-login";
import { extractExternalRoles, type RoleClaim } from "./oauth-role-claims";
import { signOAuthRoles } from "./oauth-signer";
import { isSignedOAuthPayload } from "./oauth-user-fields";

// 角色 claim 归一化拆至独立模块（文件行数门限）；此处 re-export 保持既有导入面。
export { type RoleClaim } from "./oauth-role-claims";

/** OAuth 角色同步策略（A-21 三档） */
export type OAuthRoleSyncStrategy = "idp" | "idp-on-create" | "off";

/**
 * 解析角色同步策略（env `OAUTH_ROLE_SYNC_STRATEGY`；非法/缺省 →
 * `idp-on-create`——**默认不再覆盖本地角色**，修复 A-21 主症状；
 * 需要 IdP 权威的部署显式配 `idp`）。
 */
export function resolveOAuthRoleSyncStrategy(): OAuthRoleSyncStrategy {
  const raw = process.env.OAUTH_ROLE_SYNC_STRATEGY;
  if (raw === "idp" || raw === "off") return raw;
  return "idp-on-create";
}

/**
 * OAuth 自动建号开关（A-21 三档中「禁止自动建号」维度）：
 * `OAUTH_ALLOW_ACCOUNT_PROVISIONING=false` 时，**未绑定过的新外部账号**
 * 经 OAuth 一律拒绝（准入判定+审计+模糊 302）；已绑定用户登录不受影响，
 * email 注册通道不受影响。与 `allow_registration`（A-03 全局熔断）叠加：
 * 任一关闭即拒绝——本开关是「IdP 面向匿名开放」这一攻击面的独立保险丝。
 */
export function isOAuthProvisioningAllowed(): boolean {
  return process.env.OAUTH_ALLOW_ACCOUNT_PROVISIONING !== "false";
}

/**
 * mapProfileToUser 捕获包装（每个 provider config 一个闭包，携带 providerId + roleClaim）。
 *
 * @param providerId - 提供方（闭包捕获）
 * @param roleClaim - 角色来源（闭包捕获）
 * @returns mapProfileToUser 实现
 */
export function buildOAuthProfileCapture(providerId: string, roleClaim: RoleClaim) {
  return async (profile: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const roles = extractExternalRoles(roleClaim, profile);

    // 已绑定用户：插入登录尝试记录（判定传递通道；拒绝不污染 users 快照）
    const accountId =
      typeof profile.id === "string"
        ? profile.id
        : typeof profile.sub === "string"
          ? profile.sub
          : null;
    if (accountId) {
      const { findBoundUser } = await import("@/data/users-oauth");
      const bound = await findBoundUser(providerId, accountId).catch(() => null);
      if (bound) {
        const { insertOAuthLoginAttempt } = await import("@/data/oauth-login-attempts");
        try {
          await insertOAuthLoginAttempt({ providerId, accountId, roles });
        } catch {
          // OCR-H8：判定通道 fail-closed——attempt 落库失败意味着已绑定用户的
          // 角色重判不可执行，放行会保留 IdP 已撤销/降级的过期快照；
          // 抛错拒绝本次登录（email 等非 OAuth 路径不经过此处，不受影响）
          throw new Error("oauth login attempt persistence failed");
        }
      }
    }

    // 新用户：签名载荷进建号 data（input:false additionalField，客户端不可伪造）
    const oauthRoles = await signOAuthRoles(providerId, roles).catch(() => null);
    return oauthRoles ? { ...profile, oauthRoles } : profile;
  };
}

/** 拒绝时写入审计的真实原因（含角色名，仅审计可见） */
function failReasonOf(code: OAuthDenyCode, roles: string[] | undefined): string {
  return roles && roles.length > 0 ? `${code} (${roles.join(",")})` : code;
}

/** 写审计（失败静默，不阻断拒绝） */
async function recordDenied(
  email: string | null | undefined,
  request: Request | null,
  code: OAuthDenyCode,
  roles: string[] | undefined,
): Promise<void> {
  try {
    const { insertLoginLog } = await import("@/data/audit-logs");
    await insertLoginLog({
      email: email ?? undefined,
      ip: resolveRequestIp(request),
      userAgent: request?.headers.get("user-agent") ?? undefined,
      result: "error",
      failReason: failReasonOf(code, roles),
    });
  } catch {
    // 审计失败不阻断拒绝
  }
}

/** 抛模糊 APIError（真实码仅审计；沿 handleOAuthUserInfo catch → 302） */
function throwDenied(): never {
  throw new APIError("UNAUTHORIZED", {
    code: "LOGIN_DENIED",
    message: "登录失败，请稍后重试",
  });
}

/** 判定依赖装配（动态 import：与 audit-hooks.ts 同模式，测试 mock 友好） */
async function loadDecisionDeps() {
  const [
    { getProviderDecisionConfig },
    { findRule },
    { getRoleByName },
    { findUserByUniqueField },
  ] = await Promise.all([
    import("@/data/oauth-providers"),
    import("@/data/oauth-role-rules"),
    import("@/data/roles"),
    import("@/data/users-oauth"),
  ]);
  return { getProviderDecisionConfig, findRule, getRoleByName, findUserByUniqueField };
}

/** 判定 provider 配置形状（getProviderDecisionConfig 返回，无 providerId——单独传递） */
interface DecisionProviderConfig {
  supportsRoles: boolean;
  roleClaim: "roles" | "type" | "none";
  defaultLocalRole: string | null;
  uniqueFields: string[];
  duplicatePolicy: "reject";
}

/** 构造判定入参（provider 配置 + 外部角色） */
function buildDecisionInput(
  providerId: string,
  provider: DecisionProviderConfig,
  profile: { email?: string | null; phone?: string | null; id?: string | null },
  roles: string[],
): OAuthProviderDecisionInput {
  return {
    providerId,
    supportsRoles: provider.supportsRoles,
    roleClaim: provider.roleClaim,
    defaultLocalRole: provider.defaultLocalRole,
    uniqueFields: provider.uniqueFields,
    duplicatePolicy: provider.duplicatePolicy,
    profile: { ...profile, roles },
  };
}

/** 从回调路径提取提供方 id（"/callback/{id}" 或 basePath 前缀变体；非回调 → null） */
function providerHintFromPath(path: string | null): string | null {
  if (!path) return null;
  const marker = "/callback/";
  const idx = path.indexOf(marker);
  if (idx < 0) return null;
  const id = path.slice(idx + marker.length).split(/[/?#]/)[0] ?? null;
  return id && id.length > 0 ? decodeURIComponent(id) : null;
}

/**
 * 查用户最近未消费的 OAuth 登录尝试（非 OAuth 会话返回 null）。
 *
 * @param providerHint - 本次回调提供方（A-25/§4.6 P2：按 callback 路径精确定位，
 *   多 IdP 用户不再跨源误消费他人 attempt）；无法判定时回退全绑定账号扫描
 */
async function findPendingAttemptForUser(
  userId: string,
  providerHint: string | null = null,
): Promise<{
  id: string;
  providerId: string;
  accountId: string;
  roles: string[];
} | null> {
  const [{ findBoundAccounts }, { findPendingAttempt }] = await Promise.all([
    import("@/data/users-oauth"),
    import("@/data/oauth-login-attempts"),
  ]);
  const accounts = await findBoundAccounts(userId);
  const candidates = providerHint
    ? accounts.filter((a) => a.providerId === providerHint)
    : accounts;
  for (const account of candidates) {
    const attempt = await findPendingAttempt(account.providerId, account.accountId);
    if (attempt) return attempt;
  }
  return null;
}

/**
 * 执行判定并处理结果（拒绝 → 审计 + 抛错；通过 → 返回判定输出）。
 *
 * 新用户（user.create.before）与已绑定（session.create.before）共用。
 */
async function decideAndGuard(
  providerId: string,
  profile: { email?: string | null; id?: string | null },
  roles: string[],
  request: Request | null,
  boundUser: { id: string; banned: boolean } | null,
): Promise<{ localRole: string; externalRole: string | null }> {
  const deps = await loadDecisionDeps();
  const provider = await deps.getProviderDecisionConfig(providerId);
  if (!provider) {
    await recordDenied(profile.email, request, "OAUTH_PROVIDER_CONFIG_MISSING", roles);
    throwDenied();
  }

  const decision = await resolveOAuthLoginDecision(
    buildDecisionInput(providerId, provider, profile, roles),
    {
      findRule: (pid, externalRole) => deps.findRule(pid, externalRole),
      getRole: async (name) => {
        const role = await deps.getRoleByName(name);
        return role ? { name: role.name, enabled: role.enabled } : null;
      },
      findBoundUser: async () => boundUser,
      findUserByUniqueField: (field, value, pid) => deps.findUserByUniqueField(field, value, pid),
    },
  );

  if (!decision.allow) {
    await recordDenied(profile.email, request, decision.code, roles);
    throwDenied();
  }
  return { localRole: decision.localRole, externalRole: decision.externalRole };
}

/**
 * user.create.before：新用户 OAuth 判定（签名载荷验签）。
 *
 * @param data - 待创建用户数据（email/name/oauthRoles 等）
 * @param _context - hook 上下文
 * @returns 注入角色后的 data（拒绝时抛错阻断建号）
 */
export async function oauthUserCreateBefore(
  data: Record<string, unknown>,
  context: unknown,
): Promise<Record<string, unknown>> {
  // 非 OAuth 建号（email 注册等）无签名载荷 → 放行（默认角色）。
  // 注意：字段 input:true（不得为 false），否则 provider profile 解析会在钩子前
  // 丢弃载荷（better-auth 1.7.14 parseAdditionalUserInputFromProviderProfile）。
  const rawToken = data.oauthRoles;
  if (rawToken === undefined) return data;
  if (!isSignedOAuthPayload(rawToken)) {
    delete data.oauthRoles;
    return data;
  }

  // 拒绝审计带 IP/UA（OCR-M1：hook context 携带 request）
  const request = readHookRequest(context);

  const { verifyOAuthRoles } = await import("./oauth-signer");
  const payload = await verifyOAuthRoles(rawToken);
  if (!payload) {
    // 验签失败（客户端伪造/进程密钥轮换）：删除载荷后放行默认角色——字段现在
    // input:true，若不删除会被持久化进 users.oauth_roles（NOT NULL 列）。
    delete data.oauthRoles;
    return data;
  }

  // A-21「禁止自动建号」开关：拒绝未绑定的新外部账号建号（审计+模糊 302）。
  // 仅新用户路径命中（oauthRoles 签名载荷只随 createOAuthUser 出现）。
  if (!isOAuthProvisioningAllowed()) {
    await denyProvisioning(data, request, payload.roles);
  }

  const outcome = await decideAndGuard(
    payload.providerId,
    { email: typeof data.email === "string" ? data.email : null },
    payload.roles,
    request,
    null,
  );

  // A-21 `off`：角色所有权完全归本地——建号不注入判定角色（走表 default/
  // additionalFields 最低角色 normal-user），准入判定仍然执行（规则拒绝照旧 302）。
  if (resolveOAuthRoleSyncStrategy() === "off") return data;

  return injectOAuthRoles(data, payload.providerId, outcome);
}

/** 建号开关拒绝：审计真实码 + 抛模糊 APIError（never 返回，显式 throw 防回归） */
async function denyProvisioning(
  data: Record<string, unknown>,
  request: Request | null,
  roles: string[],
): Promise<never> {
  await recordDenied(
    typeof data.email === "string" ? data.email : null,
    request,
    "OAUTH_PROVISIONING_DISABLED",
    roles,
  );
  throwDenied();
}

/**
 * 注入判定角色与外部快照列（role 为 input:false，钩子内直接改 data 生效）。
 * 白名单提升语义：externalRole 命中规则 → mappedRole；无角色维度 → provider
 * default_local_role；仅在建号生效（idp-on-create），后续登录不再覆盖。
 */
function injectOAuthRoles(
  data: Record<string, unknown>,
  providerId: string,
  outcome: { localRole: string; externalRole: string | null },
): Record<string, unknown> {
  data.role = outcome.localRole;
  data.externalRole = outcome.externalRole ?? null;
  data.externalRoleProvider = outcome.externalRole ? providerId : null;
  return data;
}

/**
 * 消费后重验 + 按 A-21 策略写回（OCR-M1：判定-消费窗口的禁用重验；复杂度收敛）。
 *
 * 角色写入按策略分派：
 * - `idp`：判定角色覆盖（旧行为，IdP 权威）
 * - `idp-on-create`（默认）：**保留本地当前角色**（currentRole），仅刷新外部
 *   角色快照列——平台管理员手工改角色不再被下次 OAuth 登录静默丢弃（A-21 主症状）
 * - `off`：完全跳过写回（消费与禁用重验仍执行）
 *
 * @param currentRole - 用户当前本地角色（getUserById 读取；null=不可得）
 */
async function consumeAndWriteback(
  sessionUserId: string,
  attempt: { id: string; providerId: string; accountId: string },
  outcome: { localRole: string; externalRole: string | null },
  currentRole: string | null,
): Promise<void> {
  const { consumeOAuthLoginAttempt } = await import("@/data/oauth-login-attempts");
  const consumed = await consumeOAuthLoginAttempt(attempt.id);
  if (!consumed) return;
  // 重新查询 banned（判定读取与消费之间的禁用窗口）——已禁用 → 拒绝会话创建
  const { findBoundAccounts } = await import("@/data/users-oauth");
  const freshBound = (await findBoundAccounts(sessionUserId)).find(
    (a) => a.providerId === attempt.providerId && a.accountId === attempt.accountId,
  );
  if (freshBound?.banned) {
    throw new Error("oauth session denied: user banned");
  }
  const strategy = resolveOAuthRoleSyncStrategy();
  if (strategy === "off") return; // 角色与快照均不写（本地全权）
  const roleToWrite = strategy === "idp" ? outcome.localRole : (currentRole ?? outcome.localRole);
  const { updateOAuthLoginSnapshot } = await import("@/data/users-oauth");
  await updateOAuthLoginSnapshot(
    sessionUserId,
    roleToWrite,
    outcome.externalRole ?? null,
    outcome.externalRole ? attempt.providerId : null,
  );
}

/**
 * session.create.before：已绑定用户 OAuth 判定（attempts 消费）。
 *
 * 覆盖已绑定用户二次登录路径（新用户建号后建会话同样触发——attempts 无记录则放行，
 * 新用户角色已由 user.create.before 注入）。
 *
 * @param session - 待创建会话
 * @param context - hook 上下文
 */
export async function oauthSessionCreateBefore(
  session: { userId: string },
  context: unknown,
): Promise<void> {
  const request = readHookRequest(context);

  // 非 OAuth 会话（email 登录等）无 attempt → 放行；
  // providerHint：回调路径精确锁定本次 attempt 来源（多 IdP 防误消费）
  const providerHint = providerHintFromPath(readHookPath(context));
  const attempt = await findPendingAttemptForUser(session.userId, providerHint);
  if (!attempt) return;

  const { bound, targetUser } = await loadAttemptSubjects(session.userId, attempt);
  const profile = { email: targetUser?.email ?? null, id: attempt.accountId };
  const outcome = await decideAttemptOrConsume(attempt, profile, request, bound);

  // 通过：原子消费 + 按策略写回（A-21：idp-on-create 保留本地角色；快照列刷新）
  await consumeAndWriteback(session.userId, attempt, outcome, targetUser?.role ?? null);
}

/** 判定上下文主体：绑定行 + 本地用户（email 归属 + 角色保留读取） */
async function loadAttemptSubjects(
  userId: string,
  attempt: { providerId: string; accountId: string },
): Promise<{
  bound: { id: string; banned: boolean } | null;
  targetUser: { email: string | null; role: string } | null;
}> {
  const { findBoundAccounts } = await import("@/data/users-oauth");
  const bound = (await findBoundAccounts(userId)).find(
    (a) => a.providerId === attempt.providerId && a.accountId === attempt.accountId,
  );
  const { getUserById } = await import("@/data/users");
  // OCR-M1：bound 路径判定携带真实 email（唯一字段冲突检查 + 拒绝审计可归属）
  const targetUser = await getUserById(userId).catch(() => null);
  return {
    bound: bound ? { id: userId, banned: bound.banned } : null,
    targetUser: targetUser ? { email: targetUser.email, role: targetUser.role } : null,
  };
}

/** 判定执行；拒绝路径先消费 attempt（防重复判定）再原样抛出 */
async function decideAttemptOrConsume(
  attempt: { id: string; providerId: string; accountId: string; roles: string[] },
  profile: { email: string | null; id: string },
  request: Request | null,
  bound: { id: string; banned: boolean } | null,
): Promise<{ localRole: string; externalRole: string | null }> {
  try {
    return await decideAndGuard(attempt.providerId, profile, attempt.roles, request, bound);
  } catch (error) {
    // 拒绝也消费；消费失败不得替换原始拒绝错误
    // （OCR-M1：原始 APIError 沿 handleOAuthUserInfo catch → 302 契约）
    await consumeQuietly(attempt.id);
    throw error;
  }
}

/** 拒绝路径消费（失败静默——拒绝语义优先，消费失败由 TTL 清理兜底） */
async function consumeQuietly(attemptId: string): Promise<void> {
  try {
    const { consumeOAuthLoginAttempt } = await import("@/data/oauth-login-attempts");
    await consumeOAuthLoginAttempt(attemptId);
  } catch {
    // ignore
  }
}

/** 从请求头解析客户端 IP（契约 1 唯一实现；A-25 收敛原「XFF 取左值」本地实现） */
function resolveRequestIp(request: Request | null | undefined): string | undefined {
  return resolveClientIp(request?.headers ?? null) ?? undefined;
}
