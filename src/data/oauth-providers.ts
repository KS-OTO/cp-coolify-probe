/**
 * OAuth 提供方数据访问层
 *
 * - 管理 oauth_providers 表的 CRUD 操作
 * - client_secret 使用 AES-256-GCM 加密存储
 * - 提供内部解密函数供 better-auth 初始化使用
 *
 * @remarks
 * - 所有函数仅限服务端调用（import "server-only"）
 * - 不在此层做权限检查（由 Server Action 层负责）
 */
import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import {
  oauthProviders,
  type OAuthProvider,
  type NewOAuthProvider,
} from "@/db/schema/oauth-providers";

// ─── 加密工具 ───────────────────────────────────────

/** 历史 v1 盐（仅解密兼容；禁止新写入）。 */
const LEGACY_KEY_SALT = "open-template-oauth-salt";
/** v2 用途标签：与 v1/其他字段密钥分离，防止密文跨用途搬移。 */
const V2_KEY_SALT = "open-template-oauth-salt:v2:client-secret";

/**
 * 从 BETTER_AUTH_SECRET 派生 AES-256 密钥（32 字节）。
 *
 * v2 使用独立用途盐；v1 仅用于读取历史密文，写路径永远走 v2。
 */
async function deriveKey(purpose: "v1" | "v2"): Promise<CryptoKey> {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode(purpose === "v2" ? V2_KEY_SALT : LEGACY_KEY_SALT),
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** 加密 clientSecret（v2：AES-256-GCM + AAD 绑定提供方记录）。 */
async function encrypt(plaintext: string, providerRecordId: string): Promise<string> {
  const key = await deriveKey("v2");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode(`oauth-client-secret:${providerRecordId}`),
    },
    key,
    encoded,
  );
  // 格式：v2.base64url(iv).base64url(ciphertext)
  return `v2.${Buffer.from(iv).toString("base64url")}.${Buffer.from(encrypted).toString("base64url")}`;
}

/** 解密 clientSecret（兼容历史 v1 `iv:ciphertext`，新值一律 v2+AAD）。 */
async function decrypt(encrypted: string, providerRecordId: string): Promise<string> {
  if (encrypted.startsWith("v2.")) {
    const key = await deriveKey("v2");
    const [, ivB64, ctB64] = encrypted.split(".");
    if (!ivB64 || !ctB64) throw new Error("Invalid encrypted format");
    const decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: Buffer.from(ivB64, "base64url"),
        additionalData: new TextEncoder().encode(`oauth-client-secret:${providerRecordId}`),
      },
      key,
      Buffer.from(ctB64, "base64url"),
    );
    return new TextDecoder().decode(decrypted);
  }
  // v1 历史格式：base64(iv):base64(ciphertext)，无 AAD。
  const key = await deriveKey("v1");
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) throw new Error("Invalid encrypted format");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(ivB64, "base64") },
    key,
    Buffer.from(ctB64, "base64"),
  );
  return new TextDecoder().decode(decrypted);
}

// ─── DTO ───────────────────────────────────────────

/** 安全的 DTO（不含明文 clientSecret） */
export interface OAuthProviderDTO {
  id: string;
  providerId: string;
  name: string;
  type: "oidc" | "oauth2";
  clientId: string;
  /** 脱敏后的 clientSecret（仅展示前 4 + 后 4 字符） */
  clientSecretMasked: string;
  discoveryUrl: string | null;
  authorizationUrl: string | null;
  tokenUrl: string | null;
  userinfoUrl: string | null;
  scopes: string[];
  pkce: boolean;
  enabled: boolean;
  icon: string | null;
  sortOrder: number;
  // v2.2：角色能力声明与唯一字段
  supportsRoles: boolean;
  defaultLocalRole: string | null;
  uniqueFields: string[];
  duplicatePolicy: string;
  // v2.2.5：角色来源
  roleClaim: "roles" | "type" | "none";
  createdAt: Date;
  updatedAt: Date;
}

/** better-auth 初始化用的活跃提供方（含解密后 clientSecret） */
export interface ActiveOAuthProviderDTO {
  providerId: string;
  clientId: string;
  clientSecret: string;
  type: "oidc" | "oauth2";
  roleClaim: "roles" | "type" | "none";
  discoveryUrl: string | null;
  authorizationUrl: string | null;
  tokenUrl: string | null;
  userinfoUrl: string | null;
  scopes: string[];
  pkce: boolean;
}

/** 登录页公开 DTO（oauth.publicList 契约端点消费） */
export interface PublicOAuthProviderDTO {
  providerId: string;
  name: string;
  icon: string | null;
  sortOrder: number;
}

// ─── 工具函数 ──────────────────────────────────────

/** 脱敏 clientSecret */
function maskSecret(_encrypted: string | null): string {
  // 对于加密后的值，显示为 ***
  return "***";
}

/** 将 DB 行转为安全 DTO */
/** OCR-M1：roleClaim 归一化（DB 自由文本 → 合法集合；未知值兜底 roles） */
function normalizeRoleClaim(value: string | null | undefined): "roles" | "type" | "none" {
  return value === "type" || value === "none" ? value : "roles";
}

function toDTO(row: OAuthProvider): OAuthProviderDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    name: row.name,
    type: row.type,
    clientId: row.clientId,
    clientSecretMasked: maskSecret(row.clientSecret),
    discoveryUrl: row.discoveryUrl,
    authorizationUrl: row.authorizationUrl,
    tokenUrl: row.tokenUrl,
    userinfoUrl: row.userinfoUrl,
    scopes: row.scopes,
    pkce: row.pkce,
    enabled: row.enabled,
    icon: row.icon,
    sortOrder: row.sortOrder,
    // v2.2（v2.2.4 修复：缺失映射导致管理页入口/回显失效）
    supportsRoles: row.supportsRoles,
    defaultLocalRole: row.defaultLocalRole,
    uniqueFields: row.uniqueFields,
    duplicatePolicy: row.duplicatePolicy,
    // v2.2.5：角色来源
    roleClaim: normalizeRoleClaim(row.roleClaim),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ─── 公开查询 ──────────────────────────────────────

/** TTL 缓存槽（globalThis：生产模块单例下跨请求共享；dev 下 Turbopack 每请求隔离 realm，由请求内原子性收敛） */
const publicProviderCacheSlot = globalThis as typeof globalThis & {
  __publicOAuthProviders?: { value: PublicOAuthProviderDTO[]; expiresAt: number };
};

/** 公开提供方缓存有效期（秒）：与活跃提供方同口径（管理员变更后最长 60s 生效） */
const PUBLIC_PROVIDER_TTL_MS = 60_000;

/**
 * 根据 provider_id 获取单个 OAuth 提供方（管理/规则校验用）。
 *
 * @param providerId - 提供方 provider_id
 * @returns 安全 DTO 或 null
 */
export async function getOAuthProviderByProviderId(
  providerId: string,
): Promise<OAuthProviderDTO | null> {
  const row = await db
    .select()
    .from(oauthProviders)
    .where(eq(oauthProviders.providerId, providerId))
    .limit(1);
  if (!row[0]) return null;
  return toDTO(row[0]);
}

/**
 * 获取提供方判定配置（OAuth 登录判定用，契约 v2.2 §3.1）。
 *
 * @param providerId - 提供方 provider_id
 * @returns 判定所需配置；提供方不存在返回 null
 */
export async function getProviderDecisionConfig(providerId: string): Promise<{
  supportsRoles: boolean;
  roleClaim: "roles" | "type" | "none";
  defaultLocalRole: string | null;
  uniqueFields: string[];
  duplicatePolicy: "reject";
} | null> {
  const [row] = await db
    .select({
      supportsRoles: oauthProviders.supportsRoles,
      roleClaim: oauthProviders.roleClaim,
      defaultLocalRole: oauthProviders.defaultLocalRole,
      uniqueFields: oauthProviders.uniqueFields,
      duplicatePolicy: oauthProviders.duplicatePolicy,
    })
    .from(oauthProviders)
    .where(eq(oauthProviders.providerId, providerId))
    .limit(1);
  if (!row) return null;
  return {
    supportsRoles: row.supportsRoles,
    roleClaim: normalizeRoleClaim(row.roleClaim),
    defaultLocalRole: row.defaultLocalRole,
    uniqueFields: row.uniqueFields ?? ["email"],
    duplicatePolicy: "reject",
  };
}

/**
 * 获取所有已启用的 OAuth 提供方（oauth.publicList 契约端点 + 根布局 socialProviders 消费）
 *
 * 带 60s TTL 进程缓存：该查询在根布局每请求执行（v2.2 起），Supabase 远程
 * 数据库下每请求跨洋查询放大延迟；管理员增删改后缓存最多滞后 60s
 * （与「动态 OAuth 需重启」语义一致）。
 *
 * @returns 轻量 DTO 数组，按 sortOrder 升序
 */
export async function getPublicOAuthProviders(): Promise<PublicOAuthProviderDTO[]> {
  const now = Date.now();
  const cached = publicProviderCacheSlot.__publicOAuthProviders;
  if (cached && cached.expiresAt > now) return cached.value;

  try {
    const rows = await db
      .select({
        providerId: oauthProviders.providerId,
        name: oauthProviders.name,
        icon: oauthProviders.icon,
        sortOrder: oauthProviders.sortOrder,
      })
      .from(oauthProviders)
      .where(eq(oauthProviders.enabled, true))
      .orderBy(oauthProviders.sortOrder);

    publicProviderCacheSlot.__publicOAuthProviders = {
      value: rows,
      expiresAt: now + PUBLIC_PROVIDER_TTL_MS,
    };
    return rows;
  } catch (err) {
    // 构建期/网络抖动降级：SSG prerender 依赖本查询，跨洋 DB 不可达时
    // 以空列表继续（登录页社交按钮由运行时动态页重新查询）；不缓存失败结果
    // （下次调用重试），避免长时间静默空列表
    if (process.env.NEXT_PHASE === "phase-production-build") {
      // eslint-disable-next-line no-console
      console.warn("[oauth-providers] 构建期查询 OAuth 提供方失败，降级为空列表", err);
      return [];
    }
    throw err;
  }
}

/** TTL 缓存槽（globalThis：生产模块单例下跨请求共享；dev 下 Turbopack 每请求隔离 realm，由请求内原子性收敛） */
const activeProviderCacheSlot = globalThis as typeof globalThis & {
  __activeOAuthProviders?: { value: ActiveOAuthProviderDTO[]; expiresAt: number };
};

/** 活跃提供方缓存有效期（秒）：管理员变更后最长 60s 生效（动态 OAuth 重启语义内） */
const ACTIVE_PROVIDER_TTL_MS = 60_000;

/**
 * 获取所有已启用的 OAuth 提供方（含解密 clientSecret）
 *
 * 仅供 better-auth 初始化使用，不应暴露给任何对外 API。
 * 带 60s TTL 进程缓存：消除 dev 下每请求重复查询+解密（ARCH-3）；
 * 管理员增删改后缓存最多滞后 60s（与「配置变更需重启生效」语义一致）。
 *
 * @internal
 */
export async function getActiveOAuthProviders(): Promise<ActiveOAuthProviderDTO[]> {
  const now = Date.now();
  const cached = activeProviderCacheSlot.__activeOAuthProviders;
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const rows = await db
    .select()
    .from(oauthProviders)
    .where(eq(oauthProviders.enabled, true))
    .orderBy(oauthProviders.sortOrder);

  const value = await Promise.all(
    rows.map(async (row) => ({
      providerId: row.providerId,
      clientId: row.clientId,
      clientSecret: row.clientSecret ? await decrypt(row.clientSecret, row.id) : "",
      type: row.type,
      roleClaim: normalizeRoleClaim(row.roleClaim),
      discoveryUrl: row.discoveryUrl,
      authorizationUrl: row.authorizationUrl,
      tokenUrl: row.tokenUrl,
      userinfoUrl: row.userinfoUrl,
      scopes: row.scopes,
      pkce: row.pkce,
    })),
  );
  activeProviderCacheSlot.__activeOAuthProviders = {
    value,
    expiresAt: now + ACTIVE_PROVIDER_TTL_MS,
  };
  return value;
}

// ─── CRUD ──────────────────────────────────────────

/**
 * 管理员获取所有 OAuth 提供方列表
 *
 * @returns 安全 DTO 数组
 */
export async function listOAuthProviders(): Promise<OAuthProviderDTO[]> {
  const rows = await db.select().from(oauthProviders).orderBy(oauthProviders.sortOrder);
  return rows.map(toDTO);
}

/**
 * 根据 ID 获取单个 OAuth 提供方
 *
 * @param id - 提供方 ID
 * @returns DTO 或 null
 */
export async function getOAuthProviderById(id: string): Promise<OAuthProviderDTO | null> {
  const row = await db.select().from(oauthProviders).where(eq(oauthProviders.id, id)).limit(1);
  if (!row[0]) return null;
  return toDTO(row[0]);
}

/**
 * 创建 OAuth 提供方
 *
 * @param input - 创建入参（不含 id/时间戳；clientSecret 可空——PKCE/public client）
 * @returns 创建的 DTO
 */
export async function createOAuthProvider(
  input: Omit<NewOAuthProvider, "id" | "createdAt" | "updatedAt" | "clientSecret"> & {
    clientSecret?: string;
  },
): Promise<OAuthProviderDTO> {
  const id = (await import("nanoid")).nanoid(21);
  const encryptedSecret = input.clientSecret ? await encrypt(input.clientSecret, id) : null;

  const inserted = await db
    .insert(oauthProviders)
    .values({
      id,
      ...input,
      clientSecret: encryptedSecret,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();

  if (!inserted[0]) throw new Error("Failed to create OAuth provider");
  return toDTO(inserted[0]);
}

/**
 * 更新 OAuth 提供方
 *
 * @param id - 提供方 ID
 * @param input - 更新字段（部分）
 * @returns 更新后的 DTO
 */
export async function updateOAuthProvider(
  id: string,
  input: Partial<{
    name: string;
    type: "oidc" | "oauth2";
    clientId: string;
    clientSecret: string;
    discoveryUrl: string | null;
    authorizationUrl: string | null;
    tokenUrl: string | null;
    userinfoUrl: string | null;
    scopes: string[];
    pkce: boolean;
    enabled: boolean;
    icon: string | null;
    sortOrder: number;
  }>,
): Promise<OAuthProviderDTO> {
  const updates: Record<string, unknown> = { ...input, updatedAt: new Date() };

  // 如果传入了新的 clientSecret，加密后再存储
  if (input.clientSecret) {
    updates.clientSecret = await encrypt(input.clientSecret, id);
  }

  const updated = await db
    .update(oauthProviders)
    .set(updates)
    .where(eq(oauthProviders.id, id))
    .returning();

  if (!updated[0]) throw new Error("OAuth provider not found");
  return toDTO(updated[0]);
}

/**
 * 删除 OAuth 提供方
 *
 * @param id - 提供方 ID
 */
export async function deleteOAuthProvider(id: string): Promise<void> {
  await db.delete(oauthProviders).where(eq(oauthProviders.id, id));
}
