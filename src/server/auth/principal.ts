/**
 * Principal 解析（P0-08 骨架 + P1-03 三通道）。
 *
 * 按端点 `x-auth` 声明选择允许的策略集合（`docs/audit/review-architect.md`
 * §2.3.2），**按声明选集合，不依次尝试**——依次尝试会让 admin cookie 意外
 * 通过 APP 端点。
 *
 * - `admin-session` / `none`：P0 语义不变（管理面尽力识别，故障降级匿名，
 *   由权限中间件决定 401/403）。
 * - `app-account`（Casdoor JWT → 本地用户映射）/ `app-device`（不透明设备
 *   令牌 → 设备台账）：**APP 通道失败必须抛 `PrincipalAuthError`，禁降级
 *   匿名**——降级匿名会让 fail-closed 契约（401 `EC-04` / 404 `EC-30` /
 *   403 `EC-29`）退化成公开访问。
 * - 设备查表超时（默认 500ms）→ `store-timeout` 失败 → 401 `EC-04` +
 *   `Retry-After`（C-15：台账慢查询不得挂起读路径）。
 *
 * `x-auth` 值来自 OpenAPI 契约（`src/lib/openapi/spec.ts` 写
 * `authenticated`，本模块归一到 `admin-session`）。
 */
import type { AuthUser } from "@/server/context";

/** 认证策略（与 `docs/audit/review-architect.md` §2.3.2 对齐） */
export type AuthStrategy = "admin-session" | "app-account" | "app-device" | "none";

/** `x-auth` 声明值 → 允许策略集合（P1-03 扩三通道） */
const AUTH_POLICIES: Record<string, readonly AuthStrategy[]> = {
  "admin-session": ["admin-session"],
  authenticated: ["admin-session"],
  "app-account": ["app-account"],
  "app-device": ["app-device"],
  none: ["none"],
};

/** 解析结果（P1-03 扩展 APP 通道字段） */
export interface Principal {
  /** 认证策略 */
  strategy: AuthStrategy;
  /** 主体 ID（admin-session / app-account = 本地用户 `users.id`；app-device = `deviceId`） */
  subjectId: string | null;
  /** 已知用户资料（仅 admin-session 填充） */
  user: AuthUser | null;
  /** APP 通道：设备标识（app-account 通道可选携带 `X-Device-Id` 声明） */
  deviceId?: string;
  /** app-device：归属账号（匿名登记设备为 null） */
  accountId?: string | null;
  /** app-device：统计同意纪元快照（C-32 写路径即时校验用） */
  consentEpoch?: number;
}

/** 未认证主体（公开端点使用） */
export const ANONYMOUS_PRINCIPAL: Principal = {
  strategy: "none",
  subjectId: null,
  user: null,
};

/**
 * APP 通道认证失败语义（HTTP 层由 `src/server/interceptors/envelope.ts`
 * 统一映射为 `EC-04` / `EC-30`）。
 *
 * - `unauthenticated`：无凭证 / 令牌无效 → 401 `EC-04`
 * - `device-state`：设备暂停中 → 401 `EC-04` + `data.hint=deviceState`
 *   （AP-29：suspended 的令牌已吊销，客户端按 hint 转说明页）
 * - `device-not-found`：不存在 / 已移除 → 404 `EC-30`（与不存在逐字节同响应）
 * - `store-timeout`：设备台账查表超时 → 401 `EC-04` + `Retry-After`
 */
export type PrincipalFailure =
  | "unauthenticated"
  | "device-state"
  | "device-not-found"
  | "store-timeout";

/** 认证失败细节 */
export interface PrincipalAuthDetails {
  /** 401 `EC-04` 的 `data.hint`（如 `device_required` / `deviceState`） */
  hint?: string;
  /** `Retry-After` 秒数（store-timeout 分支） */
  retryAfter?: number;
}

/**
 * 认证失败（APP 通道；不携带 JWT/令牌任何片段）。
 */
export class PrincipalAuthError extends Error {
  /** 失败语义（决定信封码与状态） */
  public readonly failure: PrincipalFailure;
  /** `data.hint`（可选；未指定时为 `undefined`） */
  public readonly hint: string | undefined;
  /** `Retry-After` 秒数（可选；未指定时为 `undefined`） */
  public readonly retryAfter: number | undefined;

  constructor(failure: PrincipalFailure, details: PrincipalAuthDetails = {}) {
    super(failure);
    this.name = "PrincipalAuthError";
    this.failure = failure;
    this.hint = details.hint;
    this.retryAfter = details.retryAfter;
  }
}

/**
 * 解析 `x-auth` 声明到允许策略集合。
 *
 * 未声明或未知值一律回退 `admin-session`（fail-closed）：不得因缺失声明
 * 而放行匿名访问管理端点；公开端点必须显式声明 `x-auth: none`。
 */
export function allowedStrategies(declaration: string | null | undefined): readonly AuthStrategy[] {
  if (!declaration) return AUTH_POLICIES["admin-session"]!;
  return AUTH_POLICIES[declaration.trim().toLowerCase()] ?? AUTH_POLICIES["admin-session"]!;
}

/**
 * 会话解析端口（admin-session 通道；auth 基础设施故障降级匿名）。
 */
export type SessionResolver = (headers: Headers) => Promise<AuthUser | null>;

/** app-account 通道解析结果（better-auth JWT → 本地用户） */
export interface AppAccountResolution {
  /** 本地用户 id（`users.id`，资源归属键） */
  userId: string;
  /** 设备标识声明（`X-Device-Id`，可选） */
  deviceId: string | null;
}

/**
 * app-device 通道解析结果（不透明令牌 → 设备台账读形状）。
 *
 * 端口契约（C-15 逐字节同响应要求）：
 * - 无 `Authorization`/`X-Device-Token` 凭证 → 返回 `null` → `unauthenticated`（401）
 * - 有凭证但台账查无此哈希 / 已移除 → **抛** `PrincipalAuthError("device-not-found")`，
 *   与「设备不存在」共用 404 `EC-30`，不得泄漏台账状态差异。
 */
export interface AppDeviceResolution {
  /** 设备 id（台账主键） */
  deviceId: string;
  /** 归属账号（匿名登记设备为 null） */
  accountId: string | null;
  /** 统计同意纪元快照 */
  consentEpoch: number;
  /** 台账状态：`suspended` → 401 `hint=deviceState`；`removed` 由端口抛 not-found */
  status: "active" | "suspended";
}

/**
 * 依赖注入的解析端口（测试注入假实现；生产由挂载点按通道装配）。
 */
export interface PrincipalResolvers {
  session?: SessionResolver;
  appAccount?: (headers: Headers) => Promise<AppAccountResolution | null>;
  appDevice?: (headers: Headers) => Promise<AppDeviceResolution | null>;
}

/** 设备查表默认超时（ms）：台账慢查询不得挂起读路径 */
export const DEFAULT_DEVICE_LOOKUP_TIMEOUT_MS = 500;

/** 查表超时的 `Retry-After` 秒数 */
export const DEVICE_LOOKUP_RETRY_SECONDS = 1;

/**
 * app-account 通道：Casdoor JWT 直验 → 本地用户（失败一律 fail-closed）。
 *
 * @param headers - 请求头
 * @param port - 账号解析端口
 * @returns 已认证主体
 * @throws `PrincipalAuthError` 无凭证 / 基础设施故障
 */
async function resolveAppAccount(
  headers: Headers,
  port: PrincipalResolvers["appAccount"],
): Promise<Principal> {
  let resolved: AppAccountResolution | null = null;
  try {
    resolved = port ? await port(headers) : null;
  } catch (error) {
    // 基础设施故障（JWKS 不可达等）与凭证无效同为 fail-closed 401，不放大为 500
    if (error instanceof PrincipalAuthError) throw error;
    throw new PrincipalAuthError("unauthenticated");
  }
  if (!resolved) throw new PrincipalAuthError("unauthenticated");
  return {
    strategy: "app-account",
    subjectId: resolved.userId,
    user: null,
    ...(resolved.deviceId ? { deviceId: resolved.deviceId } : {}),
  };
}

/**
 * app-device 通道：不透明令牌 → 台账（查表超时即 401，禁挂起读路径）。
 *
 * @param headers - 请求头
 * @param port - 设备解析端口
 * @param timeoutMs - 查表超时毫秒
 * @returns 已认证主体
 * @throws `PrincipalAuthError` 无凭证 / 暂停 / 超时（端口自身可抛 `device-not-found`）
 */
async function resolveAppDevice(
  headers: Headers,
  port: PrincipalResolvers["appDevice"],
  timeoutMs: number,
): Promise<Principal> {
  if (!port) throw new PrincipalAuthError("unauthenticated");
  const timeout = Promise.withResolvers<{ value: null; timedOut: true }>();
  const timer = setTimeout(() => timeout.resolve({ value: null, timedOut: true }), timeoutMs);
  const outcome = await Promise.race([
    port(headers).then((value) => ({ value, timedOut: false })),
    timeout.promise,
  ]).finally(() => clearTimeout(timer));
  if (outcome.timedOut) {
    throw new PrincipalAuthError("store-timeout", { retryAfter: DEVICE_LOOKUP_RETRY_SECONDS });
  }
  const resolved = outcome.value;
  if (!resolved) throw new PrincipalAuthError("unauthenticated");
  if (resolved.status === "suspended") {
    throw new PrincipalAuthError("device-state", { hint: "deviceState" });
  }
  return {
    strategy: "app-device",
    subjectId: resolved.deviceId,
    user: null,
    deviceId: resolved.deviceId,
    accountId: resolved.accountId,
    consentEpoch: resolved.consentEpoch,
  };
}

/**
 * admin-session 通道：尽力识别，认证设施故障降级匿名（由权限中间件裁决）。
 *
 * @param headers - 请求头
 * @param port - 会话解析端口
 * @returns 已认证主体或匿名
 */
async function resolveAdminSession(
  headers: Headers,
  port: SessionResolver | undefined,
): Promise<Principal> {
  if (!port) return ANONYMOUS_PRINCIPAL;
  try {
    const user = await port(headers);
    if (!user) return ANONYMOUS_PRINCIPAL;
    return { strategy: "admin-session", subjectId: user.id, user };
  } catch {
    // 与现有 authMiddleware 同语义：基础设施故障降级未认证，不放大为 500
    return ANONYMOUS_PRINCIPAL;
  }
}

/**
 * 按端点声明解析 principal。
 *
 * @param headers - 请求头
 * @param declaration - OpenAPI `x-auth` 声明（未声明走默认 admin-session）
 * @param resolvers - 解析端口
 * @param appDeviceTimeoutMs - 设备查表超时毫秒（测试可注入）
 * @returns 主体（APP 通道失败抛错，禁降级匿名）
 * @throws `PrincipalAuthError` APP 通道认证失败
 */
export async function resolvePrincipal(
  headers: Headers,
  declaration?: string | null,
  resolvers?: PrincipalResolvers,
  appDeviceTimeoutMs: number = DEFAULT_DEVICE_LOOKUP_TIMEOUT_MS,
): Promise<Principal> {
  const allowed = allowedStrategies(declaration);
  if (allowed.includes("app-account")) return resolveAppAccount(headers, resolvers?.appAccount);
  if (allowed.includes("app-device")) {
    return resolveAppDevice(headers, resolvers?.appDevice, appDeviceTimeoutMs);
  }
  if (!allowed.includes("admin-session")) return ANONYMOUS_PRINCIPAL;
  return resolveAdminSession(headers, resolvers?.session);
}
