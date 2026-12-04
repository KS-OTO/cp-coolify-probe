/**
 * OpenID Connect Discovery 元数据（`/.well-known/openid-configuration[/{issuer-path}]`）。
 *
 * 规范位置为 `{issuer}/.well-known/openid-configuration`，本项目默认 issuer
 * 带 `/api/auth` 前缀，该路径已由 auth catch-all 处理；根级路由作为兼容
 * 入口（部分客户端只探测域名根），两者输出的 issuer 完全一致。
 */
import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";

import { auth } from "@/lib/auth";

/** 元数据依赖运行时实例与请求 URL，禁止静态化 */
export const dynamic = "force-dynamic";

/** GET 元数据（HEAD 由 Next 自动处理） */
export const GET = oauthProviderOpenIdConfigMetadata(auth, {
  headers: { "Access-Control-Allow-Origin": "*" },
});
