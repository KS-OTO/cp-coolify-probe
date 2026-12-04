/**
 * RFC 8414 授权服务器元数据（`/.well-known/oauth-authorization-server[/{issuer-path}]`）。
 *
 * Next.js 只把 `/api/auth/**` 转发给 better-auth handler，根级 `.well-known`
 * 必须单独挂路由；官方 helper 直接调用 SERVER_ONLY 端点生成与
 * `/api/auth/.well-known/oauth-authorization-server` 一致的元数据。
 *
 * @remarks
 * - 可选 catch-all 同时覆盖 `/.well-known/oauth-authorization-server` 与
 *   `/.well-known/oauth-authorization-server/api/auth`；
 * - 元数据公开，允许跨域读取但禁止携带凭据（CORS `*`）。
 */
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";

import { auth } from "@/lib/auth";

/** 元数据依赖运行时实例与请求 URL，禁止静态化 */
export const dynamic = "force-dynamic";

/** GET 元数据（HEAD 由 Next 自动处理） */
export const GET = oauthProviderAuthServerMetadata(auth, {
  headers: { "Access-Control-Allow-Origin": "*" },
});
