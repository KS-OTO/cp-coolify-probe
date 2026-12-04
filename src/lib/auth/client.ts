/**
 * better-auth 客户端实例（浏览器端唯一入口）。
 *
 * - 供 @better-auth-ui/react 数据层（AuthDataProvider 注入）与 escape hatch 使用
 * - authClient.signIn.social({ provider: "<oidc-provider-id>" }) 触发 OIDC 跳转
 * - 业务组件禁止直调 authClient 端点，统一经 @better-auth-ui/react hooks
 *   （useSignInEmail / useSignUpEmail / useSignOut / useSession 等，见项目规则）
 *
 * @remarks
 * - baseURL 默认指向当前 origin（同源部署）
 * - 客户端类型不含 server additionalFields（如 role）：消费处按需显式声明
 *   （见 dashboard 页面的 userWithRole 模式）
 */
import { createAuthClient } from "better-auth/react";

import { apiKeyClient } from "@better-auth/api-key/client";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { ssoClient } from "@better-auth/sso/client";
import {
  adminClient,
  deviceAuthorizationClient,
  lastLoginMethodClient,
  phoneNumberClient,
  usernameClient,
  emailOTPClient,
  magicLinkClient,
  multiSessionClient,
  organizationClient,
  twoFactorClient,
} from "better-auth/client/plugins";

import { organizationAc } from "@/lib/auth/organization-access";

/**
 * better-auth React 客户端
 *
 * - baseURL 默认指向当前 origin（同源部署）
 */
const baseURL =
  process.env.NEXT_PUBLIC_BETTER_AUTH_URL ??
  (typeof window === "undefined" ? "" : window.location.origin);

let cacheBustCounter = 0;

/**
 * 认证请求的 CDN 缓存绕过（A-06 / A-42）。
 *
 * **临时层（EdgeOne 边缘缓存例外规则生效前保留，规则与移除条件见
 * `docs/deploy/edgeone-cache.md`）**：EdgeOne 曾对 `/api/auth/**` GET 按默认
 * 规则缓存（实测跨用户返回陈旧组织列表；源站 `no-store` 被边缘规则覆盖）。
 * 规则上线并验证 V-CACHE-1/2 后**必须删除本函数**——nonce 会把边缘缓存
 * 命中率打到 0 并写入海量无效对象（05-security §6.4）。
 *
 * Fetch 契约（A-42 修复）：
 * - `input` 为 `Request` 时**保留 body/method/headers**（旧实现 `fetch(url,
 *   init)` 直接丢弃 Request——better-fetch 传 Request 时 POST 登录/注册丢 body）
 * - 覆盖范围从「仅同源」修正为「同源或 authServer（`NEXT_PUBLIC_BETTER_AUTH_URL`
 *   跨域绝对地址）的 `/api/**`」——跨域 baseURL 下同样失效旧实现（F-06 P2）
 * - 出网请求统一追加 `cache-control: no-store`（对边缘/中间层的次级声明，
 *   不依赖 nonce 被忽略的场景）
 *
 * @param input - fetch 输入（RequestInfo / URL）
 * @param init - fetch 选项
 * @returns fetch Promise
 */
export function cacheBustingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (typeof window === "undefined") return fetch(input, init);
  const rawUrl = input instanceof Request ? input.url : input.toString();
  let url: URL;
  try {
    url = new URL(rawUrl, window.location.origin);
  } catch {
    return fetch(input, init);
  }
  if (!isCacheBustableOrigin(url)) return fetch(input, init);
  url.searchParams.set("_ts", `${Date.now().toString(36)}-${(cacheBustCounter += 1).toString(36)}`);
  if (input instanceof Request) {
    // Request 输入：new Request(新URL, input) 克隆保留 body/method/headers
    const busted = new Request(url.toString(), input);
    busted.headers.set("cache-control", "no-store");
    return fetch(busted, init);
  }
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  return fetch(url.toString(), { ...init, headers });
}

/**
 * 判断 URL 是否属于需绕缓存的认证面：仅 `/api/**`，且 origin 为当前站点
 * 或配置了跨域绝对地址的 authServer（同源判断用 origin 比较而非字符串前缀，
 * 防 `https://evil.com/?https://good` 式混淆）。
 */
function isCacheBustableOrigin(url: URL): boolean {
  if (!url.pathname.startsWith("/api/")) return false;
  if (url.origin === window.location.origin) return true;
  if (!baseURL || baseURL.startsWith("/api")) return false; // 相对 baseURL 恒同源
  try {
    return new URL(baseURL, window.location.origin).origin === url.origin;
  } catch {
    return false;
  }
}

/**
 * 客户端装配参数。
 *
 * 导出仅为测试接缝（A-24：断言配置形状不含 `cookieCache`；fetchOptions
 * 指向 `cacheBustingFetch`），业务代码禁止消费/改写入参对象。
 */
export const authClientConfig = {
  baseURL,
  // 客户端插件与服务端 plugins 对应（better-auth 官方最佳实践：服务端启用的
  // 插件需注册同名 client 插件才有类型化端点）。例外：genericOAuth 无
  // client 插件（1.7 升级指南已移除 genericOAuthClient，勿“补齐”——C-02 裁决）。
  // - twoFactorClient：2FA 挑战/设置（enable/verifyTotp/backup codes）
  // - adminClient：管理员用户管理/模拟登录端点
  // - organizationClient：组织/成员/邀请（多租户）
  // - lastLoginMethodClient：最近登录方式徽标
  // - multiSessionClient：多账号并存切换
  // - magicLinkClient：邮箱魔法链接登录
  // - apiKeyClient：API Key 管理（#135/#136）
  plugins: [
    twoFactorClient(),
    adminClient(),
    organizationClient({
      ac: organizationAc,
      teams: { enabled: true },
      dynamicAccessControl: { enabled: true },
    }),
    lastLoginMethodClient(),
    multiSessionClient(),
    magicLinkClient(),
    apiKeyClient(),
    passkeyClient(),
    usernameClient(),
    emailOTPClient(),
    ssoClient({ domainVerification: { enabled: true } }),
    // Phase 4/5：设备授权（/device*）与手机号（/phone-number*）
    deviceAuthorizationClient(),
    phoneNumberClient(),
    // OAuth 2.1 / OIDC Provider：同意页/账号选择/登出续流 + 自动携带 oauth_query
    oauthProviderClient(),
  ],
  // A-24（裁决 §9.1-3）：删除原 `cookieCache: { enabled: true, maxAge: 300 }`
  // ——`cookieCache` 是**服务端 session 配置**，客户端 createAuthClient 传入
  // 为无效选项（不缓存、不生效，只制造「存在 5 分钟读窗口」的错觉）。
  // 会话吊销语义为「立即生效」：展示层新鲜度由 ProtectedBoundary 的
  // focus/visibilitychange 事件驱动重取（A-43）+ guards.resolveCaller 服务端
  // DB 实时复核兜底，不存在客户端/服务端跨请求会话缓存。
  fetchOptions: { customFetchImpl: cacheBustingFetch },
};

export const authClient = createAuthClient(authClientConfig);
