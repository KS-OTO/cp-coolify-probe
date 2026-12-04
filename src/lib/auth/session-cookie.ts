/**
 * better-auth 会话 Cookie 名的单一事实源。
 *
 * better-auth 1.7.14 在 `baseURL` 为 https 时自动给全部 auth cookie 加
 * `__Secure-` 前缀（见安装包 `dist/cookies/index.mjs` 的 `secureCookiePrefix`），
 * 名字由运行时 options 决定，不是本仓库常量。proxy 中间件、OpenAPI 安全方案
 * 与测试基座此前硬编码无前缀名 → 生产（https）恒不命中：深链回跳与
 * `x-request-pathname`（A-37 首登改密）静默失效。
 *
 * @remarks
 * - 前端/中间件侧一律用 {@link hasSessionCookie}（同时接受两种名，避免把
 *   部署 scheme 绑进构建期常量；http 与 https 混跑时也不会漏判）
 * - 文档/OpenAPI 侧用 {@link sessionCookieName}（按当前 `BETTER_AUTH_URL` 计算）
 */

/** better-auth 默认会话 cookie 基名（无 `__Secure-` 前缀） */
export const SESSION_COOKIE_BASE = "better-auth.session_token";

/** better-auth 的 https 前缀常量（安装包 `cookies/cookie-utils.mjs`） */
export const SECURE_COOKIE_PREFIX = "__Secure-";

/** 当前部署是否为 https（与 better-auth 前缀判定同源：baseURL 以 https 开头） */
export function isSecureCookieDeployment(
  baseUrl: string | undefined = process.env.BETTER_AUTH_URL,
): boolean {
  return (baseUrl ?? "").startsWith("https://");
}

/** 当前部署下 better-auth 实际签发的会话 cookie 名 */
export function sessionCookieName(
  baseUrl: string | undefined = process.env.BETTER_AUTH_URL,
): string {
  return `${isSecureCookieDeployment(baseUrl) ? SECURE_COOKIE_PREFIX : ""}${SESSION_COOKIE_BASE}`;
}

/**
 * 需要识别的会话 cookie 名（当前部署名 + 基名 + 前缀名，去重）。
 *
 * 同时接受两种名而非只按 env 判定：中间件（edge）与构建期 env 可能不同步，
 * 反代终结 TLS 时也可能出现混合形态；多认一个名字不会造成误判。
 */
export function sessionCookieNames(
  baseUrl: string | undefined = process.env.BETTER_AUTH_URL,
): readonly string[] {
  return [
    ...new Set([
      sessionCookieName(baseUrl),
      SESSION_COOKIE_BASE,
      `${SECURE_COOKIE_PREFIX}${SESSION_COOKIE_BASE}`,
    ]),
  ];
}

/** Cookie 容器（NextRequest.cookies / Headers 窄化接口） */
interface CookiePresence {
  has(name: string): boolean;
}

/** cookie 容器中是否存在会话 cookie（同时接受 `__Secure-` 前缀与基名） */
export function hasSessionCookie(cookies: CookiePresence, baseUrl?: string): boolean {
  return sessionCookieNames(baseUrl).some((name) => cookies.has(name));
}

/** Cookie 头字符串中是否携带会话 cookie（测试基座/服务端拼接场景） */
export function cookieHeaderHasSession(
  cookieHeader: string | null | undefined,
  baseUrl?: string,
): boolean {
  if (!cookieHeader) return false;
  const present = new Set(
    cookieHeader
      .split(";")
      .map((part) => part.trim().split("=")[0])
      .filter((name): name is string => Boolean(name)),
  );
  return sessionCookieNames(baseUrl).some((name) => present.has(name));
}
