/**
 * emailOTP（邮箱一次性验证码）E2E（第二轮新特性）。
 *
 * 链路：真实 `send-verification-otp` → `auth_email_events`（scenario=email_otp，
 * 变量 `{ otp }` 密文）→ 测试侧解密取码（与生产 outbox 同一 AEAD 上下文）→
 * `sign-in/email-otp` 真实校验（错误码计数 + 正确码建会话）。
 *
 * 门禁：`EMAIL_CREDENTIALS_KEY` 缺失（outbox 无法加密落库）→ 显式 skip；
 * 不依赖 Mailpit 收件（outbox 解密即真实入队证据，SMTP SSRF 护栏的已知缺口
 * 见 email-delivery.spec.ts）。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { emailE2EReady, waitForAuthEmailEvent } from "../shared/email-harness";
import { collectSessionCookie, deleteE2EUser, e2eFetch, e2eGate, jsonPostOptions, provisionUser } from "./helpers";

const E = await e2eGate();
const MAIL = await emailE2EReady();
const describeE2E = E.ready && MAIL.configured ? describe : describe.skip;

const state: { userId: string; email: string; otp: string } = {
  userId: "",
  email: "",
  otp: "",
};

/** 读取 JSON 对象（非对象回空对象） */
async function jsonOf(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as unknown;
  return body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** 发送登录场景验证码（formCsrfMiddleware 校验 Origin） */
function sendOtp(email: string): Promise<Response> {
  return e2eFetch("/api/auth/email-otp/send-verification-otp", jsonPostOptions({ email, type: "sign-in" }));
}

describeE2E("emailOTP 发送 → outbox → 登录", () => {
  beforeAll(async () => {
    const user = await provisionUser("email-otp");
    state.userId = user.id;
    state.email = user.email;
  });

  afterAll(async () => {
    if (!process.env.E2E_CLEANUP) return; // 默认保留数据（A-53）
    if (state.userId) await deleteE2EUser(state.userId).catch(() => {});
  });

  it("send-verification-otp → 200，且 outbox 落库 email_otp（6 位码可解密）", async () => {
    const since = new Date(Date.now() - 5_000);
    const res = await sendOtp(state.email);
    expect(res.status, `发送验证码失败: ${await res.clone().text()}`).toBe(200);
    expect((await jsonOf(res)).success).toBe(true);

    const event = await waitForAuthEmailEvent("email_otp", state.email, since, 20_000);
    expect(event.scenario).toBe("email_otp");
    const otp = event.variables.otp;
    expect(typeof otp, `outbox 变量缺少 otp: ${JSON.stringify(event.variables)}`).toBe("string");
    state.otp = otp as string;
    expect(state.otp).toMatch(/^\d{6}$/);
  });

  it("sign-in/email-otp：错误码 → 400 INVALID_OTP（计数后仍可重试）", async () => {
    const wrong = state.otp === "000000" ? "000001" : "000000";
    const res = await e2eFetch("/api/auth/sign-in/email-otp", jsonPostOptions({ email: state.email, otp: wrong }));
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).code).toBe("INVALID_OTP");
  });

  it("sign-in/email-otp：正确码 → 200 并建立会话", async () => {
    const res = await e2eFetch("/api/auth/sign-in/email-otp", jsonPostOptions({ email: state.email, otp: state.otp }));
    expect(res.status, `验证码登录失败: ${await res.clone().text()}`).toBe(200);
    const cookie = collectSessionCookie(res);
    expect(cookie).toContain("better-auth.session_token");
    const body = await jsonOf(res);
    const user = (body.user ?? {}) as Record<string, unknown>;
    expect(user.email).toBe(state.email);
  });

  it("旧码重复使用 → 400 / 403（一次性语义，不可重放）", async () => {
    const res = await e2eFetch("/api/auth/sign-in/email-otp", jsonPostOptions({ email: state.email, otp: state.otp }));
    expect([400, 403]).toContain(res.status);
  });
});
