/**
 * Server Action 公共鉴权守卫（v2.1.1 dev 审计修复）。
 *
 * 统一三个安全语义：
 * 1. 未登录 → UNAUTHORIZED
 * 2. 已登录但 banned（被禁用）→ FORBIDDEN（红线 10：禁用即时生效，Server Action 通道闭环）
 * 3. 非管理员 → FORBIDDEN
 *
 * `requireAdminWithSession` 返回会话对象供调用方复用（SELF 保护、审计记录不再重复
 * 调用 getSession）；`requireAdmin` 保留旧签名（ActionResult | null，null=通过），
 * 兼容既有调用方。
 */
import "server-only";
import type { Session, User } from "better-auth";

import { getUserAuthStatus } from "@/data/users";
import { auth } from "@/lib/auth";
import { getCachedSession } from "@/lib/auth/cached-session";
import { getUserBanned } from "@/lib/auth/session-user";
import { asRecord, jsonField } from "@/lib/json";

/**
 * 统一调用方身份（契约 2；A-24 会话解析单一出口）。
 *
 * W4/W5/W7 复用；**字段只增不改名**。语义：
 * - `sessionExists`：better-auth 会话是否成立。**1.7.14 核心 getSession 仅解析
 *   cookie**（无 Bearer 会话令牌分支，W5 源码核实）；服务端跨身份调用（如组织
 *   impersonation）走 better-call `ctx.context.session` 注入，不经本函数。
 *   API Key 通道（无会话）由 W4 以 `sessionExists: false` 复用本形状；
 * - `role` / `banned`：**DB 实时复核值**（非会话快照）——裁决 §9.1-3 要求
 *   吊销/封禁立即生效，读路径零窗口
 * - `banExpires`：封禁到期时间；取自会话响应 user（服务端 cookieCache 关闭
 *   后即为 DB 实时值，W1 接线；banned 判定本身始终实时）
 * - `activeOrganizationId`：当前活跃组织（organization 插件写入 sessions 行，
 *   getSession 直接回传；未启用/无值为 null）
 * - `roleEnabled`：扩展字段——角色目录可用性（v2.2 角色禁用即时失效）
 */
export interface AuthCaller {
  userId: string;
  role: string | null;
  banned: boolean | null;
  banExpires: Date | null;
  activeOrganizationId: string | null;
  sessionExists: boolean;
  roleEnabled: boolean;
  /**
   * A-37 首登强制改密标记（users-admin 置位；resolveMustChangePasswordGate 消费）。
   * 读自会话 user 投影（additionalFields 注册 mustChangePassword，returnAuth 透出）；
   * 缺失/非严格 true 一律 false（防御旧数据与测试 fixture）。
   */
  mustChangePassword: boolean;
  /** 是否已绑定 2FA（users.two_factor_enabled 实时值；强制策略布局消费）。 */
  twoFactorEnabled: boolean;
}

/** better-auth getSession 返回的会话响应（最小结构，避免绑定泛型推断） */
interface SessionResponse {
  user: User;
  session?: Session & { activeOrganizationId?: string | null };
}

/** 统一操作结果（与各 action 文件本地 ActionResult 形状一致） */
export interface ActionResult {
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

/** 鉴权用会话用户（better-auth 类型不含 server additionalFields，按需窄化读取） */
export interface AdminSessionUser {
  id: string;
  name: string | null;
  email: string;
  image?: string | null;
  role?: string;
  banned?: boolean;
}

/** 鉴权用会话（仅暴露本模块消费的最小形状） */
export interface AdminSession {
  user: AdminSessionUser;
}

/** 鉴权失败错误 */
export interface AdminGuardError {
  ok: false;
  error: { code: string; message: string };
}

/** 鉴权通过结果（携带会话供复用；判别联合，ok 为字面量便于 TS 收窄） */
export type AdminSessionResult = { ok: true; session: AdminSession } | AdminGuardError;

/** 未登录错误 */
const UNAUTHORIZED: AdminGuardError = {
  ok: false,
  error: { code: "UNAUTHORIZED", message: "请先登录" },
};

/** 非管理员错误 */
const FORBIDDEN_ADMIN: AdminGuardError = {
  ok: false,
  error: { code: "FORBIDDEN", message: "仅管理员可执行此操作" },
};

/** 被禁用错误（模糊文案，不暴露禁用状态细节） */
const FORBIDDEN_BANNED: AdminGuardError = {
  ok: false,
  error: { code: "FORBIDDEN", message: "账号无权执行此操作" },
};

/** 角色被禁用错误（v2.2：模糊文案，与禁用同口径） */
const FORBIDDEN_ROLE_DISABLED: AdminGuardError = {
  ok: false,
  error: { code: "FORBIDDEN", message: "账号无权执行此操作" },
};

/** 将会话收敛为最小形状 */
function toAdminSession(session: { session: Session; user: User }): AdminSession {
  const user = asRecord(session.user);
  const role = user.role;
  const banned = user.banned;
  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      ...(session.user.image === undefined ? {} : { image: session.user.image }),
      ...(typeof role === "string" ? { role } : {}),
      ...(typeof banned === "boolean" ? { banned } : {}),
    },
  };
}

/**
 * 实时鉴权状态兜底（红线 10 / R2-F2 / v2.2 角色禁用即时失效）。
 *
 * better-auth cookieCache 缓存 300s 会话快照：禁用/降权/角色禁用后快照仍报告旧值，
 * 必须直读 DB 判定 banned/role/roleEnabled（与 oRPC 通道 requirePermission 的
 * getProfile 实时回查口径一致），否则被禁管理员可在窗口内继续操作。
 *
 * @param userId - 会话用户 ID
 * @returns 实时状态；用户不存在（已删除）返回 null
 */
async function resolveLiveAuthStatus(userId: string): Promise<{
  banned: boolean;
  role: string | null;
  roleEnabled: boolean;
  twoFactorEnabled: boolean;
} | null> {
  return getUserAuthStatus(userId);
}

/**
 * 解析会话 user 上的封禁到期时间（better-auth admin 插件字段，
 * 序列化形态可能为 Date/ISO string）。
 *
 * @param user - 会话用户（窄化读取）
 * @returns Date 或 null（缺失/非法时间）
 */
function parseBanExpires(user: unknown): Date | null {
  const raw = jsonField(user, "banExpires");
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === "string" || typeof raw === "number") {
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/**
 * 会话响应 → AuthCaller（DB 实时复核 banned/role/roleEnabled）。
 *
 * @param session - better-auth getSession 结果（null/无 user → null）
 * @returns 调用方身份；会话有效但用户已删除（DB 无行）返回 null（吊销立即生效）
 */
async function buildCaller(
  session: SessionResponse | null | undefined,
): Promise<AuthCaller | null> {
  if (!session?.user) return null;
  const live = await resolveLiveAuthStatus(session.user.id);
  if (!live) return null;
  return {
    userId: session.user.id,
    role: live.role,
    banned: live.banned,
    banExpires: parseBanExpires(session.user),
    activeOrganizationId: session.session?.activeOrganizationId ?? null,
    sessionExists: true,
    // 防御旧数据/测试 fixture：仅显式 false 视为角色禁用（与既有守卫口径一致）
    roleEnabled: live.roleEnabled ?? true,
    // A-37：同理仅严格 true 视为需强制改密（缺列 fixture 默认放行）
    mustChangePassword: jsonField(session.user, "mustChangePassword") === true,
    twoFactorEnabled: live.twoFactorEnabled ?? false,
  };
}

/**
 * 统一调用方解析（契约 2）：session cookie 或 Bearer 会话令牌 + DB 实时复核。
 *
 * 供 oRPC 鉴权点 / Server Action / 文档守卫复用（本流内 allowDocs 等已改为
 * 经由 `resolveCaller`）；API Key 通道由 W4 在同一 `AuthCaller` 形状上扩展。
 * 会话解析失败（getSession 抛错）按未认证 fail-closed 处理。
 *
 * @param headers - 请求头（含 cookie 或 Authorization: Bearer）
 * @returns 调用方身份或 null（未登录/用户已删除）
 */
export async function resolveCaller(headers: Headers): Promise<AuthCaller | null> {
  const session = await auth.api.getSession({ headers }).catch(() => null);
  return buildCaller(session);
}

/**
 * 从既有会话响应解析调用方（同请求内已调 getSession 的复用入口，避免重复
 * get-session——A-24 验收「无重复 get-session」）。
 *
 * @param session - 已解析的会话响应（如 seedSessionQuery 结果）
 * @returns 调用方身份或 null
 */
export async function resolveCallerFromSession(
  session: SessionResponse | null | undefined,
): Promise<AuthCaller | null> {
  return buildCaller(session);
}

/**
 * 请求级会话（React.cache 去重）+ 实时复核的调用方解析（Server Action 通道）。
 *
 * @returns 调用方身份或 null
 */
export async function resolveCallerFromCachedSession(): Promise<AuthCaller | null> {
  return buildCaller(await getCachedSession());
}

/**
 * 管理员鉴权（携带会话）。
 *
 * 校验顺序：登录（快照）→ banned/role（DB 实时兜底）→ admin 角色。
 *
 * @returns 通过时携带 session；失败返回错误
 */
export async function requireAdminWithSession(): Promise<AdminSessionResult> {
  const session = await getCachedSession();
  if (!session?.user) return UNAUTHORIZED;
  // 快照级快速拒绝（免 DB 查询的常见路径）
  if (getUserBanned(session.user)) return FORBIDDEN_BANNED;
  // 统一实时裁决：DB 复核 banned/role/roleEnabled（buildCaller 内含，
  // 用户已删除返回 null 与禁用同口径模糊拒绝）
  const caller = await buildCaller(session);
  if (!caller || caller.banned) return FORBIDDEN_BANNED;
  if (!caller.roleEnabled) return FORBIDDEN_ROLE_DISABLED;
  // 实时 role（cookieCache 快照 admin 但实际已降权 → 拒绝）
  if (caller.role !== "admin") return FORBIDDEN_ADMIN;
  return { ok: true, session: toAdminSession(session) };
}

/**
 * 管理员鉴权（旧签名，null=通过）。
 *
 * @returns 失败时返回错误 ActionResult；通过返回 null
 */
export async function requireAdmin(): Promise<ActionResult | null> {
  const result = await requireAdminWithSession();
  if (result.ok) return null;
  return result;
}

/**
 * 登录用户鉴权（携带会话）：校验登录 + banned（快照 + DB 实时兜底）。
 *
 * @returns 通过时携带 session；失败返回错误
 */
export async function requireUserWithSession(): Promise<AdminSessionResult> {
  const session = await getCachedSession();
  if (!session?.user) return UNAUTHORIZED;
  if (getUserBanned(session.user)) return FORBIDDEN_BANNED;
  const caller = await buildCaller(session);
  // 用户已删除（DB 无行）或实时 banned → 拒绝；角色被禁用 → 拒绝（v2.2）
  if (!caller || caller.banned) return FORBIDDEN_BANNED;
  if (!caller.roleEnabled) return FORBIDDEN_ROLE_DISABLED;
  return { ok: true, session: toAdminSession(session) };
}
