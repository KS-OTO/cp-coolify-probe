/**
 * 页面与 API 的 Content-Security-Policy 构造（纯函数，单测同目录）。
 *
 * 由 `next.config.ts` 的 `headers()` 消费；拆出模块的目的有二：
 * 1. 让「第三方资源白名单」有可执行断言（此前只有字符串常量，漏配无从发现）；
 * 2. 供测试直接校验关键指令，避免安全头回归只能靠人工抓包。
 *
 * @remarks 指令顺序固定为「基础 → 第三方」，便于 `startsWith` 断言。
 */

/**
 * Cloudflare Turnstile 的脚本 / iframe / 校验请求源。
 *
 * 三者缺一不可：脚本注入被拦 → `window.turnstile` undefined（控件空白）；
 * iframe 被拦 → 挑战框不出现；connect 被拦 → token 校验请求失败。
 */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/** 腾讯云 RUM 上报域（监控 SDK 的 beacon 目标） */
const RUM_ORIGINS = ["https://rumt-zh.com", "https://rumt-sg.com", "https://rumt-us.com"] as const;

/**
 * 构造基础 CSP（locale 页面与 `/api/**` 共用）。
 *
 * @param isProduction - 生产构建移除 `'unsafe-eval'`（v2.1.1 收紧）
 * @returns 以 `; ` 连接的 CSP 字符串
 */
export function buildBaseCsp(isProduction: boolean): string {
  const scriptSrc = isProduction
    ? "'self' 'unsafe-inline'"
    : "'self' 'unsafe-inline' 'unsafe-eval'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc} ${TURNSTILE_ORIGIN}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' https:",
    "font-src 'self' data:",
    `connect-src 'self' ${RUM_ORIGINS.join(" ")} ${TURNSTILE_ORIGIN}`,
    // 未声明 frame-src 时按 default-src 回落（'self'）——Turnstile 挑战框会被拦
    `frame-src 'self' ${TURNSTILE_ORIGIN}`,
    // 头像上传的客户端缩放使用 blob: worker（better-auth-ui resize），
    // 未声明 worker-src 时按 script-src 回落，blob: 会被拦（#90 实测）。
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/**
 * 构造 `/api-docs` 专用 CSP（独立完整，非拼接；放行 Scalar CDN，SEC-5）。
 *
 * @param isProduction - 生产构建移除 `'unsafe-eval'`
 * @returns 以 `; ` 连接的 CSP 字符串
 */
export function buildApiDocsCsp(isProduction: boolean): string {
  const scriptSrc = isProduction
    ? "'self' 'unsafe-inline'"
    : "'self' 'unsafe-inline' 'unsafe-eval'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc} https://cdn.jsdelivr.net`,
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.scalar.com",
    `connect-src 'self' ${RUM_ORIGINS.join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/**
 * 从 CSP 串中取指定指令的值（`null` 表示未声明）。
 *
 * @param csp - CSP 字符串
 * @param directive - 指令名（如 `frame-src`）
 * @returns 指令值；未声明返回 null
 */
export function readDirective(csp: string, directive: string): string | null {
  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...values] = trimmed.split(/\s+/);
    if (name === directive) return values.join(" ");
  }
  return null;
}
