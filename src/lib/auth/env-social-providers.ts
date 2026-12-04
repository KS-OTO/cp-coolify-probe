/**
 * 环境变量驱动的上游社交登录（QQ / Apple）。
 *
 * 与数据库驱动的 `oauth_providers`（genericOAuth，管理端可增删）并行：
 * - 未配置对应环境变量时**不注册**任何配置，避免暴露半可用登录按钮；
 * - QQ 无 better-auth 内建 provider，走 `genericOAuth`（QQ 的 userinfo 需要
 *   access_token + appid + openid 三参数，故使用自定义 `getUserInfo`）；
 * - Apple 使用内建 `socialProviders.apple`；未直接提供 `APPLE_CLIENT_SECRET`
 *   时，用 `APPLE_TEAM_ID` + `APPLE_KEY_ID` + `APPLE_PRIVATE_KEY` 现场签发
 *   ES256 client secret JWT（Apple 要求 ≤6 个月有效期）。
 *
 * @remarks
 * - 这些提供方属于「登录本系统」的上游 IdP（RP 侧），与本系统作为 OAuth
 *   Provider 对外签发令牌互不影响；
 * - 环境变量在实例构造期读取，变更需滚动重启（与 DB 提供方同语义）。
 */
import { createPrivateKey, sign } from "node:crypto";

import type { BetterAuthOptions } from "better-auth";

import type { GenericOAuthConfig, GenericOAuthUserInfo } from "better-auth/plugins/generic-oauth";

import { contractInput } from "@/lib/contract/input";

/** Apple client secret JWT 有效期（秒）：Apple 上限 6 个月，取 180 天留余量 */
const APPLE_CLIENT_SECRET_TTL_SECONDS = 60 * 60 * 24 * 180;

/** Base64URL 编码（无填充） */
function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

/**
 * 用 Apple 私钥现场签发 client secret JWT（ES256）。
 *
 * @param input - 团队/密钥/私钥与 clientId
 * @returns 可直接作为 `clientSecret` 的 JWT
 */
export function createAppleClientSecret(input: {
  clientId: string;
  teamId: string;
  keyId: string;
  privateKey: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "ES256", kid: input.keyId }));
  const payload = base64Url(
    JSON.stringify({
      iss: input.teamId,
      iat: now,
      exp: now + APPLE_CLIENT_SECRET_TTL_SECONDS,
      aud: "https://appleid.apple.com",
      sub: input.clientId,
    }),
  );
  const key = createPrivateKey(input.privateKey.replace(/\\n/g, "\n"));
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${signature.toString("base64url")}`;
}

/**
 * Apple 社交登录配置（未配置 `APPLE_CLIENT_ID` 时返回空对象）。
 *
 * @returns `socialProviders.apple` 配置片段
 */
export function buildEnvAppleSocialProvider(): NonNullable<BetterAuthOptions["socialProviders"]> {
  const clientId = process.env.APPLE_CLIENT_ID;
  if (!clientId) return {};
  const clientSecret =
    process.env.APPLE_CLIENT_SECRET ??
    (process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY
      ? createAppleClientSecret({
          clientId,
          teamId: process.env.APPLE_TEAM_ID,
          keyId: process.env.APPLE_KEY_ID,
          privateKey: process.env.APPLE_PRIVATE_KEY,
        })
      : undefined);
  if (!clientSecret) return {};
  return { apple: { clientId, clientSecret } };
}

/** QQ userinfo `get_user_info` 响应（仅取用到的字段） */
interface QQUserInfoResponse {
  ret?: number;
  msg?: string;
  nickname?: string;
  figureurl_qq_2?: string;
  figureurl_qq_1?: string;
}

/** QQ `oauth2.0/me` 响应 */
interface QQMeResponse {
  openid?: string;
  error_description?: string;
}

/**
 * QQ 自定义 profile 获取：先取 openid，再取用户资料。
 *
 * @param tokens - genericOAuth 换得的令牌
 * @returns 统一用户信息（无法取得身份时返回 null）
 */
async function loadQQMe(accessToken: string): Promise<QQMeResponse | null> {
  const response = await fetch(
    `https://graph.qq.com/oauth2.0/me?access_token=${encodeURIComponent(accessToken)}&fmt=json`,
  );
  if (!response.ok) return null;
  const me = contractInput<QQMeResponse>(await response.json());
  return me.openid ? me : null;
}

async function loadQQInfo(
  accessToken: string,
  clientId: string,
  openid: string,
): Promise<QQUserInfoResponse | null> {
  const params = new URLSearchParams({
    access_token: accessToken,
    oauth_consumer_key: clientId,
    openid,
  });
  const response = await fetch(`https://graph.qq.com/user/get_user_info?${params.toString()}`);
  if (!response.ok) return null;
  return contractInput<QQUserInfoResponse>(await response.json());
}

function toQQUserInfo(
  openid: string,
  info: QQUserInfoResponse | null,
): GenericOAuthUserInfo | null {
  if (info?.ret !== 0) return null;
  return {
    id: openid,
    name: info.nickname ?? openid,
    image: info.figureurl_qq_2 ?? info.figureurl_qq_1,
    email: null,
    emailVerified: false,
  };
}

async function fetchQQUserInfo(tokens: {
  accessToken?: string | undefined;
}): Promise<GenericOAuthUserInfo | null> {
  const accessToken = tokens.accessToken;
  const clientId = process.env.QQ_CLIENT_ID;
  if (!accessToken || !clientId) return null;
  try {
    const me = await loadQQMe(accessToken);
    const openid = me?.openid;
    if (!me || !openid) return null;
    return toQQUserInfo(openid, await loadQQInfo(accessToken, clientId, openid));
  } catch {
    return null;
  }
}

/**
 * QQ genericOAuth 配置（未配置 `QQ_CLIENT_ID` / `QQ_CLIENT_SECRET` 时为空）。
 *
 * @returns genericOAuth 配置数组（0 或 1 项）
 */
export function buildEnvQQOAuthConfigs(): GenericOAuthConfig[] {
  const clientId = process.env.QQ_CLIENT_ID;
  const clientSecret = process.env.QQ_CLIENT_SECRET;
  if (!clientId || !clientSecret) return [];
  return [
    {
      providerId: "qq",
      clientId,
      clientSecret,
      authorizationUrl: "https://graph.qq.com/oauth2.0/authorize",
      tokenUrl: "https://graph.qq.com/oauth2.0/token",
      userInfoUrl: "https://graph.qq.com/user/get_user_info",
      scopes: ["get_user_info"],
      // QQ 的 OAuth 2.0 实现不完整支持 PKCE，且 userinfo 依赖 openid
      pkce: false,
      getUserInfo: async (tokens) => fetchQQUserInfo(tokens),
    },
  ];
}

/** 环境变量启用的上游 providerId（供 UI 社交按钮同源展示） */
export function getEnvSocialProviderIds(): string[] {
  const ids: string[] = [];
  if (process.env.QQ_CLIENT_ID && process.env.QQ_CLIENT_SECRET) ids.push("qq");
  if (process.env.APPLE_CLIENT_ID) ids.push("apple");
  return ids;
}
