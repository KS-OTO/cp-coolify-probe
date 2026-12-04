import { describe, expect, it } from "bun:test";

import { assertAuthStartupConfig } from "./startup-config";

const FIXTURE_SECRET = ["test-only", "fixture", "secret,", "not", "a", "real", "credential!!"].join(" ");

describe("assertAuthStartupConfig（A-04/A-85 生产 fail-fast）", () => {
  // 32 字节 base64（仅测试夹具）
  const FIXTURE_EMAIL_KEY = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
  const baseEnv = () => ({
    BETTER_AUTH_SECRET: FIXTURE_SECRET,
    BETTER_AUTH_URL: "https://app.example.com",
    TRUSTED_PROXIES: "10.0.0.0/8,172.16.0.0/12",
    EMAIL_CREDENTIALS_KEY: FIXTURE_EMAIL_KEY,
    NODE_ENV: "production",
  });

  it("缺 BETTER_AUTH_SECRET → 任意环境拒绝启动", () => {
    expect(() => assertAuthStartupConfig({} as never)).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => assertAuthStartupConfig({ NODE_ENV: "production" } as never)).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("非生产环境仅要求 secret（本地 dev 无 URL/代理放行）", () => {
    expect(() =>
      assertAuthStartupConfig({ BETTER_AUTH_SECRET: FIXTURE_SECRET, NODE_ENV: "development" } as never),
    ).not.toThrow();
  });

  it("生产缺 BETTER_AUTH_URL → 拒绝启动", () => {
    const env = { ...baseEnv(), BETTER_AUTH_URL: undefined };
    expect(() => assertAuthStartupConfig(env as never)).toThrow(/BETTER_AUTH_URL/);
  });

  it("生产 TRUSTED_PROXIES 为空 → 拒绝启动（限流单桶 DoS 防线）", () => {
    expect(() => assertAuthStartupConfig({ ...baseEnv(), TRUSTED_PROXIES: "" } as never)).toThrow(/TRUSTED_PROXIES/);
  });

  it("生产配置齐全 → 放行", () => {
    expect(() => assertAuthStartupConfig(baseEnv() as never)).not.toThrow();
  });

  it("生产 http 真实域名 → 拒绝启动（Secure/__Secure- 前缀前置）", () => {
    expect(() => assertAuthStartupConfig({ ...baseEnv(), BETTER_AUTH_URL: "http://app.example.com" } as never)).toThrow(
      /https/,
    );
    // 本机 loopback 的 production 构建/E2E 豁免
    expect(() =>
      assertAuthStartupConfig({ ...baseEnv(), BETTER_AUTH_URL: "http://localhost:3100" } as never),
    ).not.toThrow();
  });

  it("生产缺 EMAIL_CREDENTIALS_KEY / 非 32B base64 → 拒绝启动", () => {
    expect(() => assertAuthStartupConfig({ ...baseEnv(), EMAIL_CREDENTIALS_KEY: undefined } as never)).toThrow(
      /EMAIL_CREDENTIALS_KEY/,
    );
    expect(() => assertAuthStartupConfig({ ...baseEnv(), EMAIL_CREDENTIALS_KEY: "not-base64-32b" } as never)).toThrow(
      /EMAIL_CREDENTIALS_KEY/,
    );
  });

  it("TRUSTED_PROXIES 含畸形 CIDR → 拒绝启动（官方解析器会静默丢弃）", () => {
    expect(() => assertAuthStartupConfig({ ...baseEnv(), TRUSTED_PROXIES: "10.0.0.0/33,abc" } as never)).toThrow(
      /invalid CIDR/,
    );
  });
});

describe("assertAuthStartupConfig — 构建期豁免", () => {
  it("next build 收集阶段（NEXT_PHASE=phase-production-build）跳过运行时网络配置校验", () => {
    expect(() =>
      assertAuthStartupConfig({
        BETTER_AUTH_SECRET: FIXTURE_SECRET,
        NODE_ENV: "production",
        NEXT_PHASE: "phase-production-build",
      } as never),
    ).not.toThrow();
  });

  it("构建期仍要求 secret（缺失导致无法生成任何产物）", () => {
    expect(() =>
      assertAuthStartupConfig({
        NODE_ENV: "production",
        NEXT_PHASE: "phase-production-build",
      } as never),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });
});

describe("assertAuthStartupConfig — CI 构建工具链豁免", () => {
  it("CI=true（构建阶段 openapi:generate 等）跳过运行时网络配置校验", () => {
    expect(() =>
      assertAuthStartupConfig({
        BETTER_AUTH_SECRET: FIXTURE_SECRET,
        NODE_ENV: "production",
        CI: "true",
      } as never),
    ).not.toThrow();
  });
});
