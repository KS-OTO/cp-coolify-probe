/**
 * Captcha（官方 better-auth captcha 插件 + Cloudflare Turnstile）E2E。
 *
 * 使用 Cloudflare 官方**测试密钥**（公开、恒通过，不依赖真实 site key）：
 * - site key: 1x00000000000000000000AA
 * - secret:  官方公开测试值（见下方常量）
 *
 * 验收：
 * 1. 管理端写入启用配置（密钥以服务端 AEAD 密文入库）后，登录端点立即生效
 *    （auth 实例由 procedure 失效重建，无需重启）；
 * 2. 缺少 `x-captcha-response` → 400（官方 MISSING_RESPONSE，fail-closed）；
 * 3. 携带测试 token → 200（官方校验通过，链路放行）；
 * 4. afterAll 关闭，避免污染其它用例。
 */
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

import { CAPTCHA_SETTING_KEYS, DEFAULT_CAPTCHA_ENDPOINTS } from "@/lib/auth/captcha-config";

import { withE2ESql } from "../shared/e2e-db";
import { ADMIN_EMAIL, ADMIN_PASSWORD, adminSignIn, e2eFetch, e2eGate } from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

// nosemgrep: generic.secrets.security.detected-generic-secret.detected-generic-secret -- Cloudflare 官方公开测试密钥
const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
// nosemgrep: generic.secrets.security.detected-generic-secret.detected-generic-secret -- Cloudflare 官方公开测试密钥
const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA"; // nosemgrep: generic.secrets.security.detected-generic-secret.detected-generic-secret

let adminCookie = "";

/** 以服务端同款 AEAD（v2 + context）加密 captcha secret */
async function encryptSecret(plaintext: string): Promise<string> {
  const { encryptEmailSecret } = await import("@/lib/email/crypto");
  return encryptEmailSecret(plaintext, "captcha:secret");
}

/** 写入/覆盖 captcha 配置（走官方系统设置 procedure → 自动失效 auth 实例） */
async function writeCaptchaSettings(enabled: boolean): Promise<void> {
  const secretEncrypted = enabled ? await encryptSecret(TURNSTILE_TEST_SECRET) : "";
  const res = await e2eFetch("/api/rpc/system/settings", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      origin: process.env.E2E_ORIGIN ?? "http://localhost:3000",
      cookie: adminCookie,
    },
    body: JSON.stringify({
      settings: {
        [CAPTCHA_SETTING_KEYS.enabled]: enabled ? "true" : "false",
        [CAPTCHA_SETTING_KEYS.siteKey]: enabled ? TURNSTILE_TEST_SITE_KEY : "",
        [CAPTCHA_SETTING_KEYS.secretEncrypted]: secretEncrypted,
        [CAPTCHA_SETTING_KEYS.endpoints]: JSON.stringify(DEFAULT_CAPTCHA_ENDPOINTS),
      },
    }),
  });
  expect([200, 204]).toContain(res.status);
}

/** 直接读库确认密文入库（不落明文） */
async function assertSecretEncrypted(): Promise<void> {
  const rows = await withE2ESql(
    (sql) => sql<{ value: string }[]>`
      select value from system_settings where key = ${CAPTCHA_SETTING_KEYS.secretEncrypted}
    `,
  );
  const value = rows[0]?.value ?? "";
  expect(value.startsWith("v2.")).toBe(true);
  expect(value).not.toContain(TURNSTILE_TEST_SECRET);
}

describeE2E("Captcha（Turnstile）端点保护", () => {
  beforeAll(async () => {
    adminCookie = await adminSignIn();
    expect(adminCookie).toBeTruthy();
  });

  afterAll(async () => {
    // 关闭，避免影响其它 spec（best-effort）
    await writeCaptchaSettings(false).catch(() => undefined);
  });

  it("启用后：缺少 captcha token 的登录请求被 400 拒绝（fail-closed）", async () => {
    await writeCaptchaSettings(true);
    await assertSecretEncrypted();

    const res = await e2eFetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: process.env.E2E_ORIGIN ?? "http://localhost:3000",
      },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("MISSING_RESPONSE");
  });

  it("携带 Turnstile 测试 token → 通过校验并登录成功", async () => {
    const res = await e2eFetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: process.env.E2E_ORIGIN ?? "http://localhost:3000",
        "x-captcha-response": "turnstile-test-token",
      },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    expect(res.status).toBe(200);
  });

  it("关闭后恢复原语义（无 token 也可登录）", async () => {
    await writeCaptchaSettings(false);
    const res = await e2eFetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: process.env.E2E_ORIGIN ?? "http://localhost:3000",
      },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    expect(res.status).toBe(200);
  });
});
