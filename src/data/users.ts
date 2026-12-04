/**
 * 用户数据访问层
 *
 * 提供管理员视角的用户查询能力：
 * - 分页列表（含搜索/筛选/排序）
 * - 用户详情（含关联 OAuth 账户和最近会话）
 * - 角色变更
 * - 启用/禁用
 *
 * @remarks
 * - 所有函数仅限服务端调用
 * - 不在此层做权限检查（由 Server Action 层负责）
 */
import "server-only";
import { and, asc, count, desc, eq, isNull, notLike, sql } from "drizzle-orm";

import { cancelActiveSubscriptions } from "@/data/billing-cancel";
import { db } from "@/db";
import { entitlementProjection } from "@/db/schema/billing";
import { deviceSessions } from "@/db/schema/devices";
import { roles } from "@/db/schema/roles";
import { userAdminIndex } from "@/db/schema/user-admin-index";
import { users, accounts, sessions } from "@/db/schema/users";

import { buildUserFilters, DELETED_EMAIL_PATTERN, type ListUsersParams } from "./users-filters";

/** drizzle 事务句柄（revokeUserCredentials 等支持事务内复用） */
type TransactionLike = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface UserListItemDTO {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  /** 手机号（官方 phone-number 插件字段，规范化仅数字；未绑定为 null） */
  phoneNumber: string | null;
  /** 手机号是否已验证（未绑定恒为 false） */
  phoneNumberVerified: boolean;
  role: string;
  banned: boolean;
  image: string | null;
  lastLoginMethod: string | null;
  createdAt: Date;
  /** 首登强制改密标记（A-37；users-admin 置位、守卫拦截消费） */
  mustChangePassword: boolean;
}

/** 列表行（身份 + APP 业务聚合） */
export interface UserListRowDTO extends UserListItemDTO {
  /** 是否存在任一 APP 业务痕迹（`identityKind().app`） */
  hasApp: boolean;
  /** 活跃设备数 */
  activeDevices: number;
  /** 未移除设备数 */
  totalDevices: number;
  /** 防护配置状态（`active`/`archived`/null） */
  policyStatus: string | null;
  /** 已授权设备数 */
  consentGranted: number;
  /** 已撤回设备数 */
  consentRevoked: number;
  /** 未表态设备数 */
  consentUnset: number;
  /** 最近认证时间 */
  lastAuthAt: Date | null;
}

export interface UserDetailDTO extends UserListItemDTO {
  updatedAt: Date;
  banReason: string | null;
  banExpires: Date | null;
  /** 个人简介（U02 资料页） */
  bio: string | null;
  /** IANA 时区偏好（U04） */
  timezone: string | null;
  /** 语言偏好（U04） */
  locale: string | null;
  /** 是否已启用两步验证（twoFactor 插件字段） */
  twoFactorEnabled: boolean;
  oauthAccounts: OAuthAccountDTO[];
  recentSessions: SessionDTO[];
}

export interface OAuthAccountDTO {
  providerId: string;
  accountId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDTO {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface ListUsersResult {
  items: UserListRowDTO[];
  total: number;
}

/**
 * 管理员获取用户分页列表
 */
export async function listUsers(params: ListUsersParams): Promise<ListUsersResult> {
  const { page, pageSize, sortBy, sortDirection } = params;
  const conditions = buildUserFilters(params);
  const [firstCondition, ...restConditions] = conditions;
  const where = firstCondition === undefined ? undefined : and(firstCondition, ...restConditions);

  const orderByFn = sortDirection === "asc" ? asc : desc;
  const sortColumn =
    sortBy === "name"
      ? users.name
      : sortBy === "email"
        ? users.email
        : sortBy === "lastAuthAt"
          ? users.lastAuthAt
          : users.createdAt;
  const from = db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
      phoneNumber: users.phoneNumber,
      phoneNumberVerified: users.phoneNumberVerified,
      role: users.role,
      banned: users.banned,
      image: users.image,
      lastLoginMethod: users.lastLoginMethod,
      mustChangePassword: users.mustChangePassword,
      createdAt: users.createdAt,
      lastAuthAt: users.lastAuthAt,
      hasApp: sql<boolean>`coalesce(${userAdminIndex.hasApp}, false)`,
      activeDevices: sql<number>`coalesce(${userAdminIndex.activeDevices}, 0)`,
      totalDevices: sql<number>`coalesce(${userAdminIndex.totalDevices}, 0)`,
      policyStatus: sql<string | null>`${userAdminIndex.policyStatus}`,
      consentGranted: sql<number>`coalesce(${userAdminIndex.consentGranted}, 0)`,
      consentRevoked: sql<number>`coalesce(${userAdminIndex.consentRevoked}, 0)`,
      consentUnset: sql<number>`coalesce(${userAdminIndex.consentUnset}, 0)`,
    })
    .from(users)
    .leftJoin(userAdminIndex, eq(userAdminIndex.userId, users.id))
    .where(where);

  const [items, totalRows] = await Promise.all([
    from
      .orderBy(orderByFn(sortColumn))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ value: count() })
      .from(users)
      .leftJoin(userAdminIndex, eq(userAdminIndex.userId, users.id))
      .where(where),
  ]);

  return { items, total: totalRows[0]?.value ?? 0 };
}

/**
 * 获取用户详情（含 OAuth 账户和最近会话）
 */
export async function getUserById(id: string): Promise<UserDetailDTO | null> {
  const [user, oauthAccountsRows, recentSessionsRows] = await Promise.all([
    db.select().from(users).where(eq(users.id, id)).limit(1),
    db
      .select({
        providerId: accounts.providerId,
        accountId: accounts.accountId,
        createdAt: accounts.createdAt,
        updatedAt: accounts.updatedAt,
      })
      .from(accounts)
      .where(eq(accounts.userId, id))
      .orderBy(desc(accounts.createdAt)),
    db
      .select({
        id: sessions.id,
        ipAddress: sessions.ipAddress,
        userAgent: sessions.userAgent,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(eq(sessions.userId, id))
      .orderBy(desc(sessions.createdAt))
      .limit(10),
  ]);

  if (!user[0]) return null;
  const u = user[0];

  return {
    id: u.id,
    name: u.name,
    email: u.email,
    emailVerified: u.emailVerified,
    phoneNumber: u.phoneNumber,
    phoneNumberVerified: u.phoneNumberVerified,
    role: u.role ?? "user",
    banned: u.banned,
    image: u.image,
    lastLoginMethod: u.lastLoginMethod,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    banReason: u.banReason,
    banExpires: u.banExpires,
    bio: u.bio,
    timezone: u.timezone,
    locale: u.locale,
    twoFactorEnabled: u.twoFactorEnabled,
    oauthAccounts: oauthAccountsRows,
    recentSessions: recentSessionsRows,
  };
}

/**
 * 轻量实时鉴权状态查询（banned + role，规避 cookieCache 快照窗口）。
 *
 * 红线 10（R2-F2 对齐 oRPC 通道）：better-auth cookieCache 最长缓存 300s
 * 会话快照，禁用/降权后守卫若只读快照会放行窗口内操作；本查询直读 DB
 * 两列，供 Server Action 守卫做实时兜底。
 *
 * @param userId - 用户 ID
 * @returns 实时鉴权状态；用户不存在返回 null
 */
export async function getUserEmailRoleStatus(
  email: string,
): Promise<{ roleEnabled: boolean } | null> {
  const [row] = await db
    .select({ roleEnabled: roles.enabled })
    .from(users)
    .leftJoin(roles, eq(users.role, roles.name))
    .where(eq(users.email, email))
    .limit(1);
  if (!row) return null;
  return { roleEnabled: row.roleEnabled ?? true };
}
/**
 * 有效 admin 计数（LAST_ADMIN 保护用）。
 *
 * @returns 未禁用且角色为 admin 的用户数
 */
export async function countActiveAdmins(): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.banned, false)));
  return row?.count ?? 0;
}
/**
 * 用户是否绑定邮箱密码凭证（删除 fail-closed 判定用，C7/P1-10）。
 *
 * @param userId - 用户 ID
 * @returns true=有 credential 账号（可走密码确认删除）
 */
export async function hasCredentialAccount(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "credential")))
    .limit(1);
  return row !== undefined;
}

/**
 * 实时鉴权状态（v2.2 扩展 roleEnabled：角色禁用即时失效）。
 *
 * @param userId - 用户 ID
 * @returns banned/role/roleEnabled；用户不存在返回 null
 */
export async function getUserAuthStatus(userId: string): Promise<{
  banned: boolean;
  role: string | null;
  roleEnabled: boolean;
  twoFactorEnabled: boolean;
} | null> {
  const [row] = await db
    .select({
      banned: users.banned,
      banExpires: users.banExpires,
      role: users.role,
      roleEnabled: roles.enabled,
      twoFactorEnabled: users.twoFactorEnabled,
    })
    .from(users)
    .leftJoin(roles, eq(users.role, roles.name))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return null;
  const now = new Date();
  return {
    banned: row.banned && (row.banExpires === null || row.banExpires > now),
    role: row.role,
    roleEnabled: row.roleEnabled ?? true,
    twoFactorEnabled: row.twoFactorEnabled ?? false,
  };
}

/**
 * 软删除用户（禁用 + 匿名化，契约 §5.12/§6.1 DELETED 终态）。
 *
 * @param userId - 用户 ID
…
 */
export async function softDeleteUser(userId: string): Promise<boolean> {
  const [row] = await db
    .update(users)
    .set({
      banned: true,
      banReason: "deleted",
      email: `deleted-${userId.slice(0, 8)}@deleted.local`,
      name: "已删除用户",
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();
  if (!row) return false;
  // 销毁凭证（P0-3 / §5.12）：吊销 API Key + 删除会话，防残留访问。
  // 红蓝对抗 P0-1：**保留 accounts 行**——OAuth 判定步骤 3 依赖 findBoundUser
  // 命中绑定以拒绝（banned → USER_DISABLED）；删除绑定会使墓碑判定不可达、
  // 同一外部身份可重新建号（软删复活）。
  await revokeUserCredentials(userId);
  await db
    .update(deviceSessions)
    .set({ revokedAt: new Date(), revokedReason: "deleted" })
    .where(and(eq(deviceSessions.accountId, userId), isNull(deviceSessions.revokedAt)));
  await cancelActiveSubscriptions(userId);
  await db
    .update(entitlementProjection)
    .set({ tier: "free", source: "default", validUntil: null, updatedAt: new Date() })
    .where(eq(entitlementProjection.userId, userId));
  return true;
}

/**
 * 删除用户已签发的 OAuth access/refresh token（顺序：access → refresh）。
 *
 * @param userId - 用户 ID
 * @param runner - 可选事务句柄
 */
export async function revokeOAuthTokensForUser(
  userId: string,
  runner: typeof db | TransactionLike = db,
): Promise<void> {
  const { oauthAccessToken, oauthRefreshToken } = await import("@/db/schema/oauth-provider");
  await runner.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
  await runner.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId));
}

/**
 * 销毁用户全部凭证（API Key 吊销 + 会话删除）。
 *
 * 软删除/注销时调用；被禁用户双通道拒绝（红线 10）。
 *
 * @param userId - 用户 ID
 * @param tx - 可选事务句柄（调用方已开启事务时并入，保证原子性）
 */
export async function revokeUserCredentials(userId: string, tx?: TransactionLike): Promise<void> {
  const [{ apiKeys }, { apikey }, { sessions: sessionsTable }] = await Promise.all([
    import("@/db/schema/api-keys"),
    import("@/db/schema/api-key"),
    // 顶层已 import sessions（@/db/schema/users），此处改名避免 no-shadow
    import("@/db/schema/users"),
  ]);
  const runner = tx ?? db;
  await Promise.all([
    runner
      .update(apiKeys)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(eq(apiKeys.userId, userId)),
    // better-auth api-key 插件签发的用户级 Key（组织级 Key 的 referenceId 是组织 ID，不在此列）
    runner
      .update(apikey)
      .set({ enabled: false, updatedAt: new Date() })
      .where(and(eq(apikey.referenceId, userId), eq(apikey.configId, "default"))),
    runner.delete(sessionsTable).where(eq(sessionsTable.userId, userId)),
  ]);
  await revokeOAuthTokensForUser(userId, runner).catch(() => undefined);
  // 组织 Key 的 referenceId 是 orgId，不在上面的 referenceId=userId 分支；按
  // metadata.createdBy 补吊销，避免封禁/注销后组织 Key 在解封时复活。
  try {
    const { disablePluginApiKeys } = await import("./api-keys");
    await disablePluginApiKeys({ configId: "organization", createdBy: userId });
  } catch {
    // 令牌级联失败仅观测；调用方（软删/封禁）不应因辅助清理回滚
  }
}

/**
 * Admin 工作台统计（用户总数/活跃/角色/组织）。
 *
 * @returns 统计 DTO
 */
export async function getUserDashboardStats(): Promise<{
  totalUsers: number;
  activeUsers: number;
  totalRoles: number;
  totalOrganizations: number;
}> {
  const [{ roles: rolesTable }, { organizationTable }] = await Promise.all([
    import("@/db/schema/roles"),
    import("@/db/schema/organization-plugin"),
  ]);
  // 前端/QA 审查 P2：totalUsers 与 activeUsers 同口径（排除软删匿名化用户）——
  // 合并为一条 COUNT + FILTER（此前两条 count 查询重复扫同条件）
  const [totalRow, totalRoles, totalOrganizations] = await Promise.all([
    db
      .select({
        total: count(),
        active: count(sql`CASE WHEN ${users.banned} = false THEN 1 END`),
      })
      .from(users)
      .where(notLike(users.email ?? "", DELETED_EMAIL_PATTERN)),
    db.$count(rolesTable),
    db.$count(organizationTable),
  ]);
  return {
    totalUsers: totalRow?.[0]?.total ?? 0,
    activeUsers: totalRow?.[0]?.active ?? 0,
    totalRoles,
    totalOrganizations,
  };
}

/**
 * 更新用户姓名（P1-3 修复：users.update 支持 name）。
 *
 * @param userId - 用户 ID
 * @param name - 新姓名
 * @returns 是否成功
 */
export async function updateUserName(userId: string, name: string): Promise<boolean> {
  const [row] = await db
    .update(users)
    .set({ name, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  return row !== undefined;
}
