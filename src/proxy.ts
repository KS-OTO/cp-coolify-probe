import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { intlayerProxy } from "next-intlayer/proxy";

import { hasSessionCookie } from "@/lib/auth/session-cookie";
import { isSafeInternalRedirect } from "@/lib/net/redirect";

/**
 * Next.js 16 Proxy（替代旧版 middleware.ts）——intlayer 官方 locale 协商
 * + 登录深链回跳捕获（A-76）。
 *
 * 行为（locale 协商由 `intlayer.config.ts` 的 `routing` 配置驱动，mode: "prefix-all"）：
 * - 无语言前缀的路径：按「cookie（INTLAYER_LOCALE）→ x-intlayer-locale 头 →
 *   Accept-Language → defaultLocale」级联检测后 302 重定向到 `/<locale>/...`
 * - 已含语言前缀的路径：放行（精确段匹配，避免 /enemy 之类误判）
 * - 与既有未加前缀的内部链接完全兼容（redirect 后 URL 收敛到带前缀规范路径）
 *
 * A-76 深链回跳（W3 侧「写入」通道；消费端 `?redirectTo=` 由登录页/W2 读取）：
 * Next 16 的 RSC 布局/服务端守卫**无法获知当前请求 pathname**（headers() 不
 * 暴露请求 URL），而布局 `redirect(/…/auth/sign-in)` 丢失用户原目标。边缘
 * proxy 是链路中唯一同时看到「完整 URL + cookie 存在性」的权威位置：
 * 1. **写入**：GET 受保护路径（`/{locale}/(dashboard|admin)/**`）且**无**会话
 *    cookie（必然未登录，会被布局守卫踢回登录页）→ 在当前响应记一次性
 *    `sign-in-redirect` httpOnly cookie（站内路径，含 query，≤2KB）
 * 2. **消费**：请求落到 `/{locale}/auth/sign-in` 且无 `redirectTo` 参数 →
 *    校验 cookie（`isSafeInternalRedirect`：仅站内相对路径，拒绝协议相对/
 *    外跳/控制字符）后 rewrite 注入 `?redirectTo=<目标>` 并清除 cookie
 *
 * @remarks
 * 不要在此手写 locale 协商逻辑——intlayerProxy 由官方维护，
 * 覆盖 Accept-Language 解析、cookie 持久化、域路由、rewrite 等能力。
 * 会话 cookie 名与 better-auth 默认一致（无 cookiePrefix，见 config.ts）；
 * 本层**不校验**会话有效性（存在性仅作为「可能未登录」的必要信号），
 * 真正裁决仍在服务端 guards（resolveCaller 实时复核）。
 */
const LOCALES = "zh-CN|zh-HK|en";
/** 受保护区（受布局守卫踢回登录页的页面族） */
const PROTECTED_PATH_RE = new RegExp(`^/(${LOCALES})/(dashboard|admin)(?:/|\\?|$)`);
/** 精确登录页（不带参数路径段） */
const SIGN_IN_PATH_RE = new RegExp(`^/(${LOCALES})/auth/sign-in$`);
/** better-auth 会话 cookie（存在性检测；https 部署带 __Secure- 前缀，见 session-cookie.ts） */
/** 一次性深链目标 cookie（写入 → 登录页消费即删） */
const PENDING_COOKIE = "sign-in-redirect";
/** pending 目标长度上限（防御超长 query 撑爆 Cookie 头） */
const MAX_PENDING_LENGTH = 2048;

/** 解码 pending 值（畸形 percent-encoding 原样返回，交由站内校验兜底拒绝） */
function decodePending(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * 消费侧：登录页且调用方未显式给 redirectTo → 有合法 pending 即 rewrite 注入。
 *
 * @param request - 当前请求
 * @returns rewrite 响应，或 null（不命中）
 */
function consumeSignInPending(request: NextRequest): NextResponse | null {
  if (!SIGN_IN_PATH_RE.test(request.nextUrl.pathname)) return null;
  if (request.nextUrl.searchParams.has("redirectTo")) return null;
  const pending = request.cookies.get(PENDING_COOKIE)?.value ?? "";
  const target = pending ? decodePending(pending) : "";
  if (!isSafeInternalRedirect(target)) return null;
  const url = new URL(request.url);
  url.searchParams.set("redirectTo", target);
  const response = NextResponse.rewrite(url);
  response.cookies.delete(PENDING_COOKIE);
  return response;
}

/**
 * 写入侧：未登录（无会话 cookie，必被布局守卫踢出）访问受保护页 → 记录目标。
 *
 * @param request - 当前请求
 * @param response - intlayer 协商响应（可能 undefined——放行即新建）
 * @returns 附带 pending cookie 的响应；无需记录时原样返回入参
 */
function stampProtectedPending(
  request: NextRequest,
  response: NextResponse | undefined,
): NextResponse | undefined {
  if (request.method !== "GET") return response;
  if (!PROTECTED_PATH_RE.test(request.nextUrl.pathname)) return response;
  if (hasSessionCookie(request.cookies)) return response;
  const { pathname, search } = request.nextUrl;
  const target = `${pathname}${search}`;
  if (target.length > MAX_PENDING_LENGTH || !isSafeInternalRedirect(pathname)) return response;
  const withCookie = response ?? NextResponse.next();
  withCookie.cookies.set(PENDING_COOKIE, encodeURIComponent(target), {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    maxAge: 600,
  });
  return withCookie;
}

/**
 * A-37 接线：受保护页（已带 locale 前缀且存在会话 cookie）由本 proxy 直达
 * 布局守卫，注入 `x-request-pathname` 请求头供服务端布局读取——Next 16 RSC
 * 布局无法获知请求 URL（headers() 不暴露），而首登强制改密拦截需要 pathname
 * 判定「是否已在改密页」（防重定向环）。
 *
 * 仅对「已前缀 + 有会话 cookie 的 GET 页面」生效：这类请求 intlayer 协商
 * 恒为直通（pass-through），本函数以带自定义请求头的 `next()` 替代，语义
 * 等价。头缺失（绕过 proxy 直连容器）时布局侧按 allow 处理（防环），
 * 拦截由客户端兜底；伪造头仅能跳过「强制改密」引导，不构成鉴权面。
 *
 * @param request - 当前请求
 * @returns 注入路径头的放行响应；不命中返回 null（交 intlayer 正常处理）
 */
function stampRequestPathname(request: NextRequest): NextResponse | null {
  if (request.method !== "GET") return null;
  if (!PROTECTED_PATH_RE.test(request.nextUrl.pathname)) return null;
  if (!hasSessionCookie(request.cookies)) return null;
  const headers = new Headers(request.headers);
  headers.set("x-request-pathname", request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

/** 旧 APP 账号路由（cp#181 合并后 308 到统一用户页） */
const LEGACY_APP_ACCOUNTS_RE = new RegExp(`^/(${LOCALES})/admin/app-accounts(?:/([^/]+))?$`);

/**
 * 旧 `/admin/app-accounts*` → 统一用户页（308，保留筛选语义）。
 *
 * query 重命名无法由 next.config.redirects 表达，故在 proxy 手写。
 */
function redirectLegacyAppAccounts(request: NextRequest): NextResponse | null {
  if (request.method !== "GET") return null;
  const match = LEGACY_APP_ACCOUNTS_RE.exec(request.nextUrl.pathname);
  if (!match) return null;
  const [, locale, accountId] = match;
  // 详情路由保留：用户详情通过 appAccountId 链入，设备/防护/活动 tab 仍可用
  if (accountId) return null;
  const url = new URL(request.url);
  {
    url.pathname = `/${locale}/admin/users`;
    url.searchParams.set("kind", "app");
    const q = url.searchParams.get("q");
    if (q) {
      url.searchParams.set("search", q);
      url.searchParams.delete("q");
    }
    const from = url.searchParams.get("from");
    if (from) {
      url.searchParams.set("createdFrom", from);
      url.searchParams.delete("from");
    }
    const to = url.searchParams.get("to");
    if (to) {
      url.searchParams.set("createdTo", to);
      url.searchParams.delete("to");
    }
    url.searchParams.delete("cursor");
  }
  return NextResponse.redirect(url, 308);
}

/**
 * Proxy 入口（Next 16 约定导出名 `proxy`）。
 *
 * @param request - 当前请求
 * @returns intlayer 协商结果 / rewrite 注入 redirectTo / 附 pending cookie 的放行
 */
export async function proxy(request: NextRequest): Promise<NextResponse | void> {
  const legacy = redirectLegacyAppAccounts(request);
  if (legacy) return legacy;
  const rewrite = consumeSignInPending(request);
  if (rewrite) return rewrite;
  const stamped = stampRequestPathname(request);
  if (stamped) return stamped;
  const response: NextResponse | undefined = intlayerProxy(request);
  return stampProtectedPending(request, response);
}

export const config = {
  // 匹配除 Next.js 内部资源、静态文件、API 路由以外的所有路径
  // ⚠️ 「api 前缀」排除是有意为之且不可收紧为 `api/` 精确段（issue #74 实验实证）：
  // 收紧后 /api-docs 会被本 proxy locale 协商 307 到 /zh-CN/api-docs（最终 404），
  // 破坏 API 文档守卫（匿名 307 登录页 / 管理员 200）。api-doc* 近名路径同此
  // 排除（#74 裁定撤销，2026-09-18）：/api-doc 自然 404（无矫正、无 locale 302
  // ——302 的 Location 基于容器内监听地址，会泄漏 0.0.0.0:3000 内网地址），
  // /api-docs 唯一确定入口直达文档守卫。
  matcher: ["/((?!api|api-doc|_next|_vercel|.*\\..*).*)"],
};
