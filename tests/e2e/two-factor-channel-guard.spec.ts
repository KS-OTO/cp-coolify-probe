/**
 * 两步验证通道阻断 E2E（第三轮 P0 回归）。
 *
 * 真实链路：sign-up → TOTP enable/activate → passwordless 邮箱 OTP 登录取码
 * → `/sign-in/email-otp` 与 `/email-otp/verify-email`（autoSignInAfterVerification）
 * 必须 403 TWO_FACTOR_REQUIRED，且不建立会话。
 *
 * 门禁：邮件 outbox 未配置（EMAIL_CREDENTIALS_KEY/DB）→ skip；不依赖 Mailpit 收件。
 */
import { createHmac } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { emailE2EReady, waitForAuthEmailEvent } from "../shared/email-harness";
import {
  E2E_USER_PASSWORD,
  collectSessionCookie,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
} from "./helpers";

const E = await e2eGate();
const MAIL = await emailE2EReady();
const describeE2E = E.ready && MAIL.configured ? describe : describe.skip;

const state: { userId: string; email: string; cookie: string; secret: string } = {
  userId: "",
  email: "",
  cookie: "",
  secret: "",
};

/** Base32 解码（RFC 4648，无填充）。 */
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.toUpperCase().replace(/=+$/g, "");
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP（HMAC-SHA1 / 30s / 6 位）。 */
function totp(secret: string, timestamp = Date.now()): string {
  const counter = Math.floor(timestamp / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** 当前时间步及 ±1 步（30s）的 TOTP；仅测试侧容错，不放松服务端校验。 */
function totpCandidates(secret: string, now = Date.now()): string[] {
  return [...new Set([-1, 0, 1].map((step) => totp(secret, now + step * 30_000)))];
}

async function jsonOf(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as unknown;
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

describeE2E("2FA passwordless 通道阻断（P0）", () => {
  beforeAll(async () => {
    const user = await provisionUser("2fa-guard");
    state.userId = user.id;
    state.email = user.email;
    state.cookie = user.cookie;

    const enable = await e2eFetch(
      "/api/auth/two-factor/enable",
      jsonPostOptions({ password: E2E_USER_PASSWORD }, state.cookie),
    );
    expect(enable.status, `enable 失败: ${await enable.clone().text()}`).toBe(200);
    const body = await jsonOf(enable);
    const uri = typeof body.totpURI === "string" ? body.totpURI : "";
    expect(uri).not.toBe("");
    state.secret = new URL(uri).searchParams.get("secret") ?? "";
    expect(state.secret).not.toBe("");

    let activate = await e2eFetch(
      "/api/auth/two-factor/verify-totp",
      jsonPostOptions({ code: totp(state.secret) }, state.cookie),
    );
    // 本机时钟可能落后/超前服务器超过 30s：按 ±1 时间步重试（仅测试容错）。
    for (const code of totpCandidates(state.secret).slice(1)) {
      if (activate.status === 200) break;
      activate = await e2eFetch("/api/auth/two-factor/verify-totp", jsonPostOptions({ code }, state.cookie));
    }
    expect(activate.status, `activate 失败: ${await activate.clone().text()}`).toBe(200);
  });

  afterAll(async () => {
    if (process.env.E2E_CLEANUP && state.userId) {
      await deleteE2EUser(state.userId).catch(() => undefined);
    }
  });

  it("email-OTP 登录 → 403 TWO_FACTOR_REQUIRED，无会话 cookie", async () => {
    const since = new Date(Date.now() - 5_000);
    const send = await e2eFetch(
      "/api/auth/email-otp/send-verification-otp",
      jsonPostOptions({ email: state.email, type: "sign-in" }),
    );
    expect(send.status).toBe(200);
    const event = await waitForAuthEmailEvent("email_otp", state.email, since, 20_000);
    const otp = event.variables.otp;
    expect(typeof otp).toBe("string");

    const res = await e2eFetch("/api/auth/sign-in/email-otp", jsonPostOptions({ email: state.email, otp }));
    expect(res.status, `应阻断 email-OTP 登录: ${await res.clone().text()}`).toBe(403);
    expect((await jsonOf(res)).code).toBe("TWO_FACTOR_REQUIRED");
    expect(collectSessionCookie(res)).not.toContain("better-auth.session_token");
  });

  it("email-OTP verify-email（autoSignIn）→ 403，不创建会话", async () => {
    const since = new Date(Date.now() - 5_000);
    const send = await e2eFetch(
      "/api/auth/email-otp/send-verification-otp",
      jsonPostOptions({ email: state.email, type: "email-verification" }),
    );
    expect(send.status).toBe(200);
    const event = await waitForAuthEmailEvent("email_otp", state.email, since, 20_000);
    const otp = event.variables.otp;
    expect(typeof otp).toBe("string");

    const res = await e2eFetch("/api/auth/email-otp/verify-email", jsonPostOptions({ email: state.email, otp }));
    expect(res.status, `应阻断 verify-email 自动登录: ${await res.clone().text()}`).toBe(403);
    expect((await jsonOf(res)).code).toBe("TWO_FACTOR_REQUIRED");
    expect(collectSessionCookie(res)).not.toContain("better-auth.session_token");
  });
});
