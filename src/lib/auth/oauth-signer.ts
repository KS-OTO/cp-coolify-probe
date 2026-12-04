/**
 * OAuth 外部角色签名载荷（v2.2.5 契约 C16）。
 *
 * mapProfileToUser 把提取的外部角色数组经 HMAC 签名后附加到返回 profile
 * （oauthRoles additionalField，input:false——客户端不可伪造），
 * user.create.before 验签后用于新用户判定。
 *
 * 签名密钥：BETTER_AUTH_SECRET 派生（与 OAuth clientSecret 加密同源）。
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { asRecord, jsonArray } from "@/lib/json";

const VERSION = "v1";

/** 签名载荷明文结构 */
export interface OAuthRolesPayload {
  providerId: string;
  roles: string[];
}

/** 派生 HMAC 密钥（PBKDF2-SHA256，与 oauth-providers 加密同参数） */
async function deriveKey(): Promise<Buffer> {
  // OCR-M1：BETTER_AUTH_SECRET 运行期固定 → 派生结果确定，模块级缓存
  // （globalThis 槽位与 oauth-providers TTL 缓存同模式；登录热路径避免每次
  // 100k 次迭代重算）
  const cached = asRecord<{ __oauthRolesKey?: Buffer }>(globalThis).__oauthRolesKey;
  if (cached) return cached;

  const { webcrypto } = await import("node:crypto");
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  const keyMaterial = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await webcrypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode("open-template-oauth-roles-salt"),
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  const key = Buffer.from(bits);
  asRecord<{ __oauthRolesKey?: Buffer }>(globalThis).__oauthRolesKey = key;
  return key;
}

/**
 * 签名外部角色载荷。
 *
 * @param providerId - OAuth 源
 * @param roles - 外部角色数组
 * @returns `v1.<base64url(payload)>.<base64url(sig)>`
 */
export async function signOAuthRoles(providerId: string, roles: string[]): Promise<string> {
  const key = await deriveKey();
  const payload = Buffer.from(JSON.stringify({ providerId, roles }), "utf8").toString("base64url");
  const sig = createHmac("sha256", key).update(`${VERSION}.${payload}`).digest("base64url");
  return `${VERSION}.${payload}.${sig}`;
}

/** 拆分 `v1.payload.sig` 三段；格式不符返回 null */
function splitSignedToken(token: string): [string, string, string] | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [version, payloadB64, sigB64] = parts;
  if (version === undefined || payloadB64 === undefined || sigB64 === undefined) return null;
  return [version, payloadB64, sigB64];
}

/**
 * 验签并解析外部角色载荷。
 *
 * @param token - 签名载荷（oauthRoles additionalField 值）
 * @returns 解析后的 payload；验签失败/格式非法返回 null
 */
function parseOAuthRolesPayload(payloadB64: string): OAuthRolesPayload | null {
  try {
    const parsed = asRecord(JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")));
    const roles = jsonArray(parsed.roles);
    if (typeof parsed.providerId !== "string" || !roles) return null;
    return {
      providerId: parsed.providerId,
      roles: roles.filter((r): r is string => typeof r === "string"),
    };
  } catch {
    return null;
  }
}

export async function verifyOAuthRoles(
  token: string | null | undefined,
): Promise<OAuthRolesPayload | null> {
  if (!token || typeof token !== "string") return null;
  const signed = splitSignedToken(token);
  if (!signed || signed[0] !== VERSION) return null;
  const [version, payloadB64, sigB64] = signed;
  const key = await deriveKey();
  const expected = createHmac("sha256", key).update(`${version}.${payloadB64}`).digest();
  const actual = Buffer.from(sigB64, "base64url");
  if (
    expected.length !== actual.length ||
    !timingSafeEqual(new Uint8Array(expected), new Uint8Array(actual))
  ) {
    return null;
  }
  return parseOAuthRolesPayload(payloadB64);
}
