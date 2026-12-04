/**
 * App 鉴权 adapter（issue #181 身份收敛后）。
 *
 * 职责：better-auth 签发的非对称 JWT（Bearer）→ 本地 `users.id`（fail-closed）。
 *
 * - 本地 JWKS 验签：启动/首次使用载入 `/api/auth/jwks`（或 `AUTH_JWKS_BOOTSTRAP`），
 *   未知 `kid` 限流刷新；刷新失败继续用旧键（stale-if-error）。
 * - 算法白名单：`EdDSA` / `ES256`（better-auth `jwt()` 默认 Ed25519）。
 * - `iss` / `aud` 显式校验；`sub` 即 `users.id`，不再有 Casdoor `sub` 映射。
 * - 撤销短名单：`identity_revocations` 30s 缓存，命中 403。
 * - 每次成功认证节流写 `users.last_auth_at`（距上次 <5min 不写）。
 * - 审计：成功/失败均落 `login_logs`（失败按 IP 采样）。
 *
 * 设备令牌（`dst_`）不经过本模块，仍由设备域独立校验。
 */
import { createLocalJWKSet, jwtVerify, type JWK, type JWTVerifyGetKey } from "jose";

import { contractInput } from "@/lib/contract/input";

import { createDefaultAuditSink, type AppAuthAuditSink } from "./app-auth-audit";

/** 鉴权失败（稳定错误码，消息面模糊） */
export class AppAuthError extends Error {
  /** UNAUTHORIZED=未登录/无效 JWT；FORBIDDEN_BANNED=被禁/已撤销 */
  public readonly code: "UNAUTHORIZED" | "FORBIDDEN_BANNED";

  constructor(code: "UNAUTHORIZED" | "FORBIDDEN_BANNED") {
    super(code === "UNAUTHORIZED" ? "未登录或凭证无效" : "账号已禁用");
    this.name = "AppAuthError";
    this.code = code;
  }
}

/** 验证后的 JWT 载荷（本 adapter 消费的字段子集） */
export interface VerifiedJwtPayload {
  sub?: string;
  iss?: string;
  aud?: string | string[];
}

/** JWT 验证函数签名（默认本地 JWKS 实现；测试注入） */
export type VerifyJwt = (token: string) => Promise<{ payload: VerifiedJwtPayload }>;

/** 鉴权通过后的请求身份 */
export interface AppAuthContext {
  /** 本地用户 id（users.id，业务归属键） */
  userId: string;
  /** 设备标识（X-Device-Id，可选，≤64 字符） */
  deviceId: string | null;
}

/** 依赖注入视图（测试隔离点） */
export interface AppAuthDeps {
  /** 从 Authorization 头提取的 Bearer token（无则视为未认证） */
  bearerToken: string | null;
  /** X-Device-Id 头（可选） */
  deviceId: string | null;
  /** JWT 验证函数 */
  verifyJwt: VerifyJwt;
  /** 期望 issuer（缺省 = BETTER_AUTH_URL） */
  issuer: string | null;
  /** 期望 audience（缺省 = BETTER_AUTH_URL） */
  audience: string | null;
  /** `sub`（users.id）→ 本地用户；null 即不存在。roleEnabled=false 视为账号禁用。 */
  findUserById: (
    userId: string,
  ) => Promise<{ id: string; banned: boolean; roleEnabled?: boolean } | null>;
  /** 是否在撤销短名单中（封禁/强制下线） */
  isRevoked: (userId: string) => Promise<boolean>;
  /** 节流写最近认证时间（失败不阻断） */
  touchLastAuth: (userId: string, now: Date) => Promise<void>;
  /** 客户端 IP（审计用） */
  clientIp?: string | null;
  /** User-Agent（审计用） */
  userAgent?: string | null;
  /** 请求关联 ID */
  requestId?: string | null;
  /** 审计写入器 */
  audit?: AppAuthAuditSink;
}

/** JWKS 本地缓存（进程级） */
interface JwksCacheEntry {
  set: JWTVerifyGetKey;
  fetchedAt: number;
}

let cachedJwks: JwksCacheEntry | null = null;
const JWKS_TTL_MS = 300_000;
const JWKS_FORCE_REFRESH_MIN_MS = 10_000;
let lastForceRefreshAt = 0;

/** 解析部署期 bootstrap 公钥（非法/空返回 null） */
function bootstrapKeys(): JWK[] | null {
  const bootstrap = process.env.AUTH_JWKS_BOOTSTRAP;
  if (!bootstrap) return null;
  try {
    const parsed = contractInput<{ keys?: JWK[] }>(JSON.parse(bootstrap));
    return Array.isArray(parsed.keys) && parsed.keys.length > 0 ? parsed.keys : null;
  } catch {
    return null;
  }
}

/** 拉取 `/api/auth/jwks` 公钥集 */
async function remoteKeys(): Promise<JWK[]> {
  const base = process.env.BETTER_AUTH_URL;
  if (!base) throw new AppAuthError("UNAUTHORIZED");
  const url = new URL("/api/auth/jwks", base).toString();
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const json = contractInput<{ keys?: JWK[] }>(await res.json());
  if (!Array.isArray(json.keys) || json.keys.length === 0) throw new Error("empty jwks");
  return json.keys;
}

/** 写入进程级缓存并返回验签键集 */
function cacheKeys(keys: JWK[], now: number): JWTVerifyGetKey {
  cachedJwks = { set: createLocalJWKSet({ keys }), fetchedAt: now };
  return cachedJwks.set;
}

/** 命中进程缓存时返回键集（否则 null） */
function cachedKeys(force: boolean, now: number): JWTVerifyGetKey | null {
  if (!cachedJwks) return null;
  if (!force && now - cachedJwks.fetchedAt < JWKS_TTL_MS) return cachedJwks.set;
  if (force && now - lastForceRefreshAt < JWKS_FORCE_REFRESH_MIN_MS) return cachedJwks.set;
  return null;
}

/** 读取公钥集（bootstrap 优先，否则拉取 `/api/auth/jwks`） */
async function loadJwks(force = false): Promise<JWTVerifyGetKey> {
  const now = Date.now();
  const cached = cachedKeys(force, now);
  if (cached) return cached;
  const local = bootstrapKeys();
  if (local) return cacheKeys(local, now);
  try {
    const remote = await remoteKeys();
    lastForceRefreshAt = now;
    return cacheKeys(remote, now);
  } catch {
    if (cachedJwks) return cachedJwks.set;
    throw new AppAuthError("UNAUTHORIZED");
  }
}

/** 默认 JWT 验证实现（本地 JWKS + 算法白名单） */
function createDefaultVerifyJwt(): VerifyJwt {
  return async (token) => {
    const issuer = normalizeBase(process.env.BETTER_AUTH_URL ?? null);
    const audience = normalizeBase(
      process.env.APP_JWT_AUDIENCE ?? process.env.BETTER_AUTH_URL ?? null,
    );
    if (!issuer || !audience) throw new AppAuthError("UNAUTHORIZED");
    const verify = async (set: JWTVerifyGetKey) =>
      jwtVerify(token, set, {
        algorithms: ["EdDSA", "ES256"],
        issuer,
        audience,
        clockTolerance: 30,
      });
    let set = await loadJwks();
    try {
      const { payload } = await verify(set);
      return { payload: payload };
    } catch (error) {
      // 未知 kid / 轮换：强制刷新一次再试
      if (isNoMatchingKey(error)) {
        set = await loadJwks(true);
        const { payload } = await verify(set);
        return { payload: payload };
      }
      throw error;
    }
  };
}

/** 去掉末尾斜杠，统一 issuer/audience 比较 */
function normalizeBase(value: string | null): string | null {
  return value ? value.replace(/\/+$/, "") : null;
}

/** jose 未知 kid 错误判定 */
function isNoMatchingKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ERR_JWKS_NO_MATCHING_KEY"
  );
}

/** JWT claims 校验（sub 必填；iss/aud 由 jose 校验） */
function assertJwtClaims(payload: VerifiedJwtPayload): string {
  const sub = payload.sub;
  if (!sub || typeof sub !== "string" || sub.length === 0) {
    throw new AppAuthError("UNAUTHORIZED");
  }
  return sub;
}

/** 设备标识归一（缺失/超 64 字符 → null） */
function normalizeDeviceId(raw: string | null): string | null {
  return raw && raw.length > 0 && raw.length <= 64 ? raw : null;
}

/** 撤销短名单缓存（30s） */
const revocationCache = new Map<string, { revoked: boolean; expiresAt: number }>();
const REVOCATION_TTL_MS = 30_000;

/**
 * 鉴权 App 请求。
 *
 * @param deps - 依赖注入视图
 * @returns 鉴权通过的请求身份
 * @throws AppAuthError UNAUTHORIZED（无 token / 验签失败 / sub 无用户）
 *                   FORBIDDEN_BANNED（本地用户被禁或撤销短名单命中）
 */
export async function authenticateAppRequest(deps: AppAuthDeps): Promise<AppAuthContext> {
  const audit = deps.audit ?? createDefaultAuditSink(deps);
  if (!deps.bearerToken) {
    await audit({ outcome: "error", code: "APP_AUTH_NO_TOKEN" });
    throw new AppAuthError("UNAUTHORIZED");
  }
  let payload: VerifiedJwtPayload;
  try {
    payload = (await deps.verifyJwt(deps.bearerToken)).payload;
  } catch {
    await audit({ outcome: "error", code: "APP_AUTH_SIGNATURE_INVALID" });
    throw new AppAuthError("UNAUTHORIZED");
  }

  let userId: string;
  try {
    userId = assertJwtClaims(payload);
  } catch {
    await audit({ outcome: "error", code: "APP_AUTH_CLAIMS_MISMATCH" });
    throw new AppAuthError("UNAUTHORIZED");
  }
  const user = await deps.findUserById(userId);
  if (!user) {
    await audit({ outcome: "error", code: "APP_AUTH_UNKNOWN_USER" });
    throw new AppAuthError("UNAUTHORIZED");
  }
  if (user.banned || user.roleEnabled === false || (await deps.isRevoked(user.id))) {
    await audit({ outcome: "error", code: "APP_AUTH_BANNED", userId: user.id });
    throw new AppAuthError("FORBIDDEN_BANNED");
  }
  const deviceId = normalizeDeviceId(deps.deviceId);
  await audit({
    outcome: "success",
    code: "APP_AUTH_OK",
    userId: user.id,
    deviceId,
  });
  try {
    await deps.touchLastAuth(user.id, new Date());
  } catch {
    // 最近认证时间写入失败不阻断鉴权
  }
  return { userId: user.id, deviceId };
}

/** 从 Authorization 头提取 Bearer token */
export function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader?.startsWith("Bearer ")) return null;
  const token = authorizationHeader.slice("Bearer ".length).trim();
  return token || null;
}

/**
 * 生产依赖装配：本地 JWKS + `users.id` 直查 + 撤销短名单。
 *
 * DB 访问沿用仓库惰性动态 import 约定，避免 procedure 模块与 DB 链静态耦合。
 */
export function createDefaultAppAuthDeps(): AppAuthDeps {
  return {
    bearerToken: null,
    deviceId: null,
    verifyJwt: createDefaultVerifyJwt(),
    issuer: normalizeBase(process.env.BETTER_AUTH_URL ?? null),
    audience: normalizeBase(process.env.APP_JWT_AUDIENCE ?? process.env.BETTER_AUTH_URL ?? null),
    findUserById: async (userId) => {
      const { getUserAuthStatus } = await import("@/data/users");
      const status = await getUserAuthStatus(userId);
      if (!status) return null;
      return { id: userId, banned: status.banned, roleEnabled: status.roleEnabled };
    },
    isRevoked: async (userId) => {
      const now = Date.now();
      const cached = revocationCache.get(userId);
      if (cached && cached.expiresAt > now) return cached.revoked;
      const [{ db }, { identityRevocations }, { and, eq, isNull, or, gt }] = await Promise.all([
        import("@/db"),
        import("@/db/schema"),
        import("drizzle-orm"),
      ]);
      const rows = await db
        .select({ userId: identityRevocations.userId })
        .from(identityRevocations)
        .where(
          and(
            eq(identityRevocations.userId, userId),
            or(
              isNull(identityRevocations.expiresAt),
              gt(identityRevocations.expiresAt, new Date()),
            ),
          ),
        )
        .limit(1);
      const revoked = rows.length > 0;
      revocationCache.set(userId, { revoked, expiresAt: now + REVOCATION_TTL_MS });
      return revoked;
    },
    touchLastAuth: async (userId, now) => {
      const { touchUserLastAuth } = await import("@/data/users-last-auth");
      await touchUserLastAuth(userId, now);
    },
  };
}
