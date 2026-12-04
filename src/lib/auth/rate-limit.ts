import type { BetterAuthOptions } from "better-auth";

import { DEFAULT_AUTH_POLICY, type AuthPolicy } from "@/lib/auth/policy";
import { asRecord } from "@/lib/json";
import { resolveClientIp } from "@/lib/net/client-ip";

/** 生产运行时判定（构建/启动期常量；测试可覆写 NODE_ENV） */
function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

/** 限流键解析失败（null IP）时的严档共享桶：60s 内最多 5 次（A-04 fail-closed） */
const FAIL_CLOSED_RATE_LIMIT_MAX = 5;

/** 受“登录尝试次数/窗口”策略约束的密码登录端点 */
const SIGN_IN_RATE_LIMIT_PATHS = [
  "/sign-in/email",
  "/sign-in/username",
  "/sign-in/phone-number",
] as const;

/** 未解析出客户端 IP 的累计计数（globalThis 槽位，健康面/巡检消费；A-04 告警） */
export function getUnresolvedRateLimitIpCount(): number {
  const slot = asRecord<Record<string, number | undefined>>(globalThis);
  return slot.__unresolvedRateLimitIpCount ?? 0;
}

/** 观测一次限流键 IP 解析失败（告警一次 + 计数） */
function observeUnresolvedRateLimitIp(path: string): void {
  const slot = asRecord<Record<string, number | undefined>>(globalThis);
  const next = (slot.__unresolvedRateLimitIpCount ?? 0) + 1;
  slot.__unresolvedRateLimitIpCount = next;
  if (next === 1) {
    console.warn(
      `[auth:rate-limit] 首个无法解析客户端 IP 的请求命中（path=${path}）——检查 TRUSTED_PROXIES/边缘 XFF 配置；该类请求已落入更严共享桶（${FAIL_CLOSED_RATE_LIMIT_MAX}/60s），而非默认桶`,
    );
  }
}

/** A-04 fail-closed 敏感路径集（爆破/发信滥用入口） */
const FAIL_CLOSED_RATE_LIMIT_PATHS = [
  "/sign-in/email",
  "/sign-in/username",
  "/sign-in/social",
  // 手机号通道：send-otp 直接产生短信费用；verify/reset 属验证码爆破面
  "/phone-number/send-otp",
  "/phone-number/verify",
  "/phone-number/request-password-reset",
  "/phone-number/reset-password",
  "/sign-in/phone-number",
  "/sign-up/email",
  // 1.7.14 真实端点名为 /request-password-reset（/forget-password 仅 email-otp
  // 插件的废弃别名，本项目未安装）——旧键是死代码，发信滥用面未受保护。
  "/request-password-reset",
  "/send-verification-email",
  "/reset-password",
  "/sign-in/magic-link",
  "/magic-link/verify",
  // emailOTP（`plugins.ts` → buildEmailOtpOptions）：登录/验证码校验属爆破面，
  // send/request 端点属发信滥用面——IP 不可解析时与其它敏感路径同落严桶。
  "/sign-in/email-otp",
  "/email-otp/send-verification-otp",
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
] as const;

/**
 * 原生端点限流（红线 6 / 契约 §8.4：内置 /sign-in|sign-up 等 10s×3 + 全局 60 req/min/IP）。
 *
 * A-04（P0，05-security §8.1）：
 * - 官方桶键 = `resolveClientIp 同口径真实 IP|path`（advanced.ipAddress 已配
 *   trustedProxies 从右向左剥离）；**解析失败（null）不再共享默认桶**——
 *   customRules 消费契约 1 `resolveClientIp(headers)`，敏感路径落更严桶 + 告警计数。
 * - `E2E_DISABLE_RATE_LIMIT` 仅非生产生效（生产误设即全关 = P0 面；官方配置表 ⚠️ 项收口）。
 */
export function buildRateLimit(
  policy: AuthPolicy = DEFAULT_AUTH_POLICY,
): NonNullable<BetterAuthOptions["rateLimit"]> {
  const production = isProductionRuntime();
  // E2E 专用关闭：仅当 E2E_RUN_ID 显式存在（测试进程注入，生产永不设置）
  const e2eContext = Boolean(process.env.E2E_RUN_ID);
  const e2eDisabled = (e2eContext || !production) && process.env.E2E_DISABLE_RATE_LIMIT === "true";
  const customRules: NonNullable<BetterAuthOptions["rateLimit"]>["customRules"] = {};
  for (const path of FAIL_CLOSED_RATE_LIMIT_PATHS) {
    // nosemgrep: javascript.express.security.audit.remote-property-injection.remote-property-injection -- path 来自常量元组
    customRules[path] = (request: Request, rule) => {
      if (resolveClientIp(request.headers)) return rule; // IP 可解析：官方按 IP 分桶照常 // nosemgrep: javascript.express.security.audit.remote-property-injection.remote-property-injection
      observeUnresolvedRateLimitIp(path);
      // fail-closed 只能更严：官方 special rule（sign-in/sign-up 10s×3、
      // request-password-reset 60s×3）不得被本兜底放宽；仅对无限流的路径
      // 施加 60s 窗口与 5 次上限。
      return {
        window: Math.max(rule.window ?? 0, 60),
        max: Math.min(rule.max ?? FAIL_CLOSED_RATE_LIMIT_MAX, FAIL_CLOSED_RATE_LIMIT_MAX),
      };
    };
  }
  // 登录尝试策略：IP 可解析时使用管理员配置的窗口/次数（默认 5 次/15 分钟）；
  // IP 不可解析时保持 fail-closed 的 60s×≤5 严档，绝不放宽。
  for (const path of SIGN_IN_RATE_LIMIT_PATHS) {
    customRules[path] = (request: Request, rule) => {
      if (resolveClientIp(request.headers)) {
        return { window: policy.loginWindow, max: policy.loginMax };
      }
      observeUnresolvedRateLimitIp(path);
      return {
        window: Math.max(rule.window ?? 0, 60),
        max: Math.min(
          policy.loginMax,
          rule.max ?? FAIL_CLOSED_RATE_LIMIT_MAX,
          FAIL_CLOSED_RATE_LIMIT_MAX,
        ),
      };
    };
  }
  return {
    enabled: !e2eDisabled,
    window: 60,
    max: 60,
    storage: "memory",
    customRules,
  };
}
