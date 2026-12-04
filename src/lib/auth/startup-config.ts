/**
 * 认证启动配置断言（A-04/A-85 生产 fail-fast；index.ts 顶层调用）。
 *
 * 自 config.ts 拆分（≤500 行门）；parseTrustedProxies 仍是单一事实源。
 */
import { findInvalidTrustedProxies } from "@better-auth/core/utils/ip";

import { parseTrustedProxies } from "./config";

/** 回环 URL（本地 production 构建/E2E）：允许 http，真实域名部署不允许 */
const LOOPBACK_URL_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** `EMAIL_CREDENTIALS_KEY` 是否为合法 32 字节 base64（outbox AEAD 密钥） */
export function isValidEmailCredentialsKey(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    return Buffer.from(raw, "base64").length === 32;
  } catch {
    return false;
  }
}

/** https 或本机 loopback（后者允许本地 production 构建/E2E） */
function assertHttpsUrl(url: string): void {
  if (url.startsWith("https://") || LOOPBACK_URL_RE.test(url)) return;
  throw new Error(
    "BETTER_AUTH_URL must use https:// in production (session cookies lose Secure/__Secure- prefix).",
  );
}

/** outbox AEAD 密钥必须存在且为 32 字节 base64 */
function assertEmailCredentialsKey(raw: string | undefined): void {
  if (isValidEmailCredentialsKey(raw)) return;
  throw new Error(
    "EMAIL_CREDENTIALS_KEY is required in production (32-byte base64; auth email outbox encryption).",
  );
}

export function assertAuthStartupConfig(env: NodeJS.ProcessEnv): void {
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is not set. Check your .env.local file.");
  }
  // 构建期（next build 收集页面数据时 NODE_ENV=production 且 NEXT_PHASE 已置）不做
  // 运行时网络配置校验：CI 构建机通常没有 TRUSTED_PROXIES；真正的启动面在
  // next start / 容器入口，届时同一断言生效（fail-fast 目标不变）。
  if (env.NEXT_PHASE === "phase-production-build") return;
  // CI/构建工具链（Dockerfile build 阶段、GitHub Actions）以 NODE_ENV=production
  // 执行 openapi:generate 等脚本，不应被运行时 fail-fast 阻断；真实容器/进程
  // 运行时不设 CI（Dockerfile runtime 仅设 PORT/NODE_ENV）。生产误设 CI=true
  // 会跳过本断言——部署配置禁止设置该变量。
  if (env.CI === "true") return;
  if (env.NODE_ENV !== "production") return;
  if (!env.BETTER_AUTH_URL) {
    throw new Error(
      "BETTER_AUTH_URL is required in production (cookie secure/origin checks depend on it).",
    );
  }
  // https 是 Secure 属性与 `__Secure-` cookie 前缀的共同前置；http 真实域名会让
  // 会话 cookie 走明文链路并静默失去前缀。仅本机 loopback 部署豁免。
  assertHttpsUrl(env.BETTER_AUTH_URL);
  // 认证邮件 outbox 恒装配 → requireEmailVerification / 改邮箱 / 删号确认恒开；
  // 缺密钥时 outbox 写入必抛（AEAD 密钥缺失），注册用户将永远无法完成验证。
  assertEmailCredentialsKey(env.EMAIL_CREDENTIALS_KEY);
  const trustedProxies = parseTrustedProxies(env.TRUSTED_PROXIES);
  if (trustedProxies.length === 0) {
    throw new Error(
      "TRUSTED_PROXIES is required in production (comma-separated CIDR of your LB/proxy source ranges); " +
        "without it rate-limit bucketing falls back to a single shared per-path bucket (A-04).",
    );
  }
  // 畸形 CIDR 会被官方解析器静默丢弃 → 等同未配置（多段 XFF 一律 null，全站
  // 共享桶）。启动期直接拒绝，避免 fail-fast 形同虚设。
  const invalidProxies = findInvalidTrustedProxies(trustedProxies);
  if (invalidProxies.length > 0) {
    throw new Error(
      `TRUSTED_PROXIES contains invalid CIDR entries: ${invalidProxies.join(", ")} (each entry must be IP or CIDR).`,
    );
  }
}
