/**
 * E2E · 线上四集成真实配置验收（只读）。
 *
 * 与 `smtp-management` / `sms-management`（会自建并清理通道）不同，本用例
 * **不写任何配置**，只核验线上 d1 的终态；真实密钥经环境变量注入，禁止入库。
 *
 * 覆盖：
 * 1. 邮件：唯一启用通道 = 阿里云邮件推送（smtpdm.aliyun.com:465、SSL）；
 * 2. 短信：唯一启用通道 = 阿里云短信（社区守望 / SMS_232964349）；
 * 3. 机器人验证：captcha 已启用、provider=cloudflare-turnstile、端点含登录；
 * 4. 真实 secret 有效：Cloudflare siteverify 对 dummy token 返回
 *    `invalid-input-response`（secret 无效时是 `invalid-input-secret`）；
 * 5. 登录 fail-closed：不带 captcha token 调 `/api/auth/sign-in/email` → 400。
 *
 * 门禁：`E2E_REAL_INTEGRATIONS=1` + `E2E_DATABASE_URL`（d1 库）+
 * `EMAIL_CREDENTIALS_KEY`（与服务器同值，仅用于本地解密核对）时执行，否则 skip。
 */

import { request as httpsRequest } from "node:https";

import { describe, expect, it } from "bun:test";

import { decryptEmailSecret } from "@/lib/email/crypto";

import { withE2ESql } from "../shared/e2e-db";
import { e2eFetch } from "./helpers";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const READY =
  Boolean(BASE) &&
  process.env.E2E_REAL_INTEGRATIONS === "1" &&
  Boolean(process.env.E2E_DATABASE_URL) &&
  Boolean(process.env.EMAIL_CREDENTIALS_KEY);

const describeLive = READY ? describe : describe.skip;

describeLive("线上四集成真实配置（只读）", () => {
  it("邮件通道：唯一启用 = 阿里云邮件推送 465/SSL", async () => {
    const rows = await withE2ESql(
      (sql) =>
        sql<{ host: string; port: number; secure: boolean; username: string }[]>`
        SELECT host, port, secure, username FROM email_providers WHERE enabled = true
      `,
    );
    expect(rows.length, "启用中的邮件通道应恰好 1 条").toBe(1);
    expect(rows[0]?.host).toBe("smtpdm.aliyun.com");
    expect(rows[0]?.port).toBe(465);
    expect(rows[0]?.secure).toBe(true);
    expect(rows[0]?.username).toBe("support@mail.18bit.cn");
  });

  it("短信通道：唯一启用 = 阿里云短信（社区守望 / SMS_232964349）", async () => {
    const rows = await withE2ESql(
      (sql) =>
        sql<{ code: string; sign_name: string; template_code: string }[]>`
        SELECT code, sign_name, template_code FROM sms_providers WHERE enabled = true
      `,
    );
    expect(rows.length, "启用中的短信通道应恰好 1 条").toBe(1);
    expect(rows[0]?.code).toBe("aliyun");
    expect(rows[0]?.sign_name).toBe("社区守望");
    expect(rows[0]?.template_code).toBe("SMS_232964349");
  });

  it("机器人验证：已启用且真实 secret 被 Cloudflare 接受", async () => {
    const settings = await withE2ESql(
      (sql) =>
        sql<{ key: string; value: string }[]>`
        SELECT key, value FROM system_settings WHERE key LIKE 'security.captcha.%'
      `,
    );
    const map = new Map(settings.map((row) => [row.key, row.value]));
    expect(map.get("security.captcha.enabled")).toBe("true");
    expect(map.get("security.captcha.provider")).toBe("cloudflare-turnstile");
    expect(map.get("security.captcha.endpoints") ?? "").toContain("/sign-in/email");

    const encrypted = map.get("security.captcha.secret_encrypted") ?? "";
    expect(encrypted.length, "captcha secret 密文缺失").toBeGreaterThan(0);
    const secret = await decryptEmailSecret(encrypted, "captcha:secret");
    const payload = await new Promise<{ success?: boolean; "error-codes"?: string[] }>((resolve, reject) => {
      // happy-dom 接管全局 fetch 且拦跨源请求，这里必须走 node:https 原生通道
      const body = new URLSearchParams({ secret, response: "e2e-dummy-token" }).toString();
      const req = httpsRequest(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
        },
        (res) => {
          let raw = "";
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => (raw += chunk));
          res.on("end", () => {
            try {
              resolve(JSON.parse(raw) as { success?: boolean; "error-codes"?: string[] });
            } catch (error) {
              reject(error instanceof Error ? error : new Error(String(error)));
            }
          });
        },
      );
      req.on("error", reject);
      req.end(body);
    });
    expect(payload.success).toBe(false);
    // secret 无效会是 invalid-input-secret；票据无效才是 invalid-input-response
    expect(payload["error-codes"] ?? []).toContain("invalid-input-response");
  });

  it("登录 fail-closed：缺少 captcha token → 400", async () => {
    const res = await e2eFetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: new URL(BASE).origin },
      body: JSON.stringify({ email: "captcha-probe@example.com", password: "irrelevant-123" }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string; message?: string };
    expect(body.code ?? body.message ?? "").toContain("MISSING_RESPONSE");
  });
});
