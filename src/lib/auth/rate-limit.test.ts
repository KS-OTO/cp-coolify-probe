import { describe, expect, it } from "bun:test";

import { buildRateLimit, getUnresolvedRateLimitIpCount } from "./rate-limit";

describe("buildRateLimit（A-04 fail-closed + E2E 凭据）", () => {
  it("无法解析 IP 的敏感路径落严桶：窗口不小于 60s、上限不超过官方值", () => {
    const limits = buildRateLimit();
    const rules = limits.customRules ?? {};
    const path = "/sign-in/email";
    const rule = rules[path] as (
      request: Request,
      base: { window?: number; max?: number },
    ) => {
      window: number;
      max: number;
    };
    expect(typeof rule).toBe("function");

    const before = getUnresolvedRateLimitIpCount();
    const fallback = rule(new Request("https://app.test/api/auth/sign-in/email"), { window: 10, max: 3 });
    // fail-closed 只能更严：官方 10s×3 → 60s×3（不得放宽成 5 次/10s）
    expect(fallback).toEqual({ window: 60, max: 3 });
    expect(getUnresolvedRateLimitIpCount()).toBe(before + 1);

    // IP 可解析（单值 XFF）→ 使用系统设置策略（默认 5 次/15 分钟）
    const withIp = rule(
      new Request("https://app.test/api/auth/sign-in/email", {
        headers: { "x-forwarded-for": "203.0.113.9" },
      }),
      { window: 10, max: 3 },
    );
    expect(withIp).toEqual({ window: 900, max: 5 });
  });

  it("无 special rule 的路径：60s 窗口 + 5 次上限", () => {
    const limits = buildRateLimit();
    const rule = limits.customRules?.["/reset-password"] as (
      request: Request,
      base: { window?: number; max?: number },
    ) => { window: number; max: number };
    expect(rule(new Request("https://app.test/api/auth/reset-password"), { window: 60, max: 60 })).toEqual({
      window: 60,
      max: 5,
    });
  });

  it("发信端点键与 better-auth 1.7.14 实际路径对齐（无死键 /forget-password）", () => {
    const keys = Object.keys(buildRateLimit().customRules ?? {});
    expect(keys).toContain("/request-password-reset");
    expect(keys).toContain("/send-verification-email");
    expect(keys).not.toContain("/forget-password");
    expect(keys).toContain("/sign-in/email");
    expect(keys).toContain("/sign-up/email");
    // emailOTP：登录/校验（爆破面）与 send/request（发信滥用面）同落严桶
    expect(keys).toContain("/sign-in/email-otp");
    expect(keys).toContain("/email-otp/send-verification-otp");
    expect(keys).toContain("/email-otp/check-verification-otp");
    expect(keys).toContain("/email-otp/request-password-reset");
  });

  it("生产 + E2E_RUN_ID + 关闭开关 → enabled=false", () => {
    const prev = { ...process.env };
    process.env.NODE_ENV = "production";
    process.env.E2E_RUN_ID = "unit-run";
    process.env.E2E_DISABLE_RATE_LIMIT = "true";
    try {
      expect(buildRateLimit().enabled).toBe(false);
    } finally {
      process.env = prev;
    }
  });

  it("生产无 E2E_RUN_ID → 开关不生效（生产语义不变）", () => {
    const prev = { ...process.env };
    process.env.NODE_ENV = "production";
    delete process.env.E2E_RUN_ID;
    process.env.E2E_DISABLE_RATE_LIMIT = "true";
    try {
      expect(buildRateLimit().enabled).not.toBe(false);
    } finally {
      process.env = prev;
    }
  });
});
