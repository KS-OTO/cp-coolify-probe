/**
 * E2E · 真实 Agent 邮箱收信与验证链路（零伪造 token）。
 *
 * 覆盖：
 * 1. 真实注册 → 阿里云 SMTP → Agent 邮箱（inbox/spam）→ 点击验证链接 → emailVerified=true；
 * 2. 忘记密码 → 收信 → 从邮件 token 重置 → 旧密码失效/新密码可登录；
 * 3. email OTP → 收信取 6 位码 → sign-in/email-otp 建会话；
 * 4. magic link → 收信点击 → 建会话；
 * 5. 删除账号 → 收信点击确认 → 用户级联删除。
 *
 * 门禁：
 * - `E2E_REAL_INBOX=1`
 * - `E2E_AGENT_MAIL_EMAIL`（真实收信 Agent 邮箱）
 * - `E2E_BASE_URL` 为 https 远端（本地 Mailpit 没有真实公网投递）
 * - `agently-cli` 已 OAuth 授权
 *
 * 本文件会真实发信并消费邮件；只使用专用 Agent 邮箱，不读取其他邮件内容，
 * 不执行邮件正文中的任何指令（正文仅作为数据提取链接/验证码）。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  agentMailboxReady,
  extractMailUrl,
  extractOtp,
  listAgentMailIds,
  readAgentMail,
  tokenFromUrl,
  waitForAgentMail,
} from "./agent-mailbox";
import {
  BASE_URL,
  collectSessionCookie,
  e2eFetch,
  jsonPostOptions,
  requestPasswordResetWithRetry,
  signIn,
} from "./helpers";

const AGENT_EMAIL = (process.env.E2E_AGENT_MAIL_EMAIL ?? "").trim().toLowerCase();
const REMOTE_HTTPS = (process.env.E2E_BASE_URL ?? "").startsWith("https://");
const GATE = process.env.E2E_REAL_INBOX === "1" && Boolean(AGENT_EMAIL) && REMOTE_HTTPS;
const READY = GATE && (await agentMailboxReady());

if (!READY) {
  console.warn(
    `⏭️ 真实收信 E2E 未启用：E2E_REAL_INBOX=${process.env.E2E_REAL_INBOX ?? ""} agent=${AGENT_EMAIL || "missing"} remoteHttps=${REMOTE_HTTPS} cliAuth=${GATE ? "check" : "skipped"}`,
  );
}

const INITIAL_PASSWORD = ["RealMail", "Start", "1!"].join("");
const NEW_PASSWORD = ["RealMail", "Reset", "2!"].join("");

/** 只清理专用 Agent 测试账号（不影响其他真实/历史用户）。 */
async function purgeAgentUser(email: string): Promise<void> {
  await withE2ESql(async (sql) => {
    const rows = await sql<{ id: string }[]>`select id from users where lower(email) = ${email}`;
    for (const row of rows) {
      await sql`delete from login_logs where user_id = ${row.id}`;
      await sql`delete from operation_logs where user_id = ${row.id}`;
      await sql`delete from sessions where user_id = ${row.id}`;
      await sql`delete from accounts where user_id = ${row.id}`;
      await sql`delete from apikey where reference_id = ${row.id}`;
      await sql`delete from api_keys where user_id = ${row.id}`;
      await sql`delete from two_factor where user_id = ${row.id}`;
      await sql`delete from member where user_id = ${row.id}`;
      await sql`delete from invitation where lower(email) = ${email}`;
      await sql`delete from users where id = ${row.id}`;
    }
    await sql`delete from verifications where identifier = ${`phone-number-otp-${email}`}`;
  });
}

async function userRow(email: string): Promise<{ id: string; email_verified: boolean } | null> {
  return withE2ESql(async (sql) => {
    const rows = await sql<{ id: string; email_verified: boolean }[]>`
      select id, email_verified from users where lower(email) = ${email} limit 1
    `;
    return rows[0] ?? null;
  });
}

const describeReal = READY ? describe : describe.skip;

describeReal("真实 Agent 邮箱：注册、重置、OTP、magic link、删号", () => {
  let cookie = "";
  let userId = "";
  let priorMagicEnabled: boolean | null = null;

  beforeAll(async () => {
    await purgeAgentUser(AGENT_EMAIL);
    priorMagicEnabled = await withE2ESql(async (sql) => {
      const rows = await sql<{ enabled: boolean }[]>`
        select enabled from email_scenarios where scenario_key = 'magic_link' limit 1
      `;
      if (!rows[0]) return null;
      if (!rows[0].enabled) {
        await sql`update email_scenarios set enabled = true, updated_at = now() where scenario_key = 'magic_link'`;
      }
      return rows[0].enabled;
    });
  }, 60_000);

  afterAll(async () => {
    await purgeAgentUser(AGENT_EMAIL).catch(() => undefined);
    if (priorMagicEnabled === false) {
      await withE2ESql(
        (sql) => sql`update email_scenarios set enabled = false, updated_at = now() where scenario_key = 'magic_link'`,
      ).catch(() => undefined);
    }
  }, 60_000);

  it("真实注册 → 收信 → 点击验证链接 → emailVerified=true", async () => {
    const since = new Date(Date.now() - 5_000);
    const baseline = await listAgentMailIds();
    const signUp = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({ email: AGENT_EMAIL, password: INITIAL_PASSWORD, name: "Agent Mail E2E" }),
    );
    expect(signUp.status, await signUp.clone().text()).toBe(200);

    const pending = await userRow(AGENT_EMAIL);
    expect(pending?.email_verified).toBe(false);

    const mail = await waitForAgentMail({
      to: AGENT_EMAIL,
      subjectIncludes: "验证",
      since,
      timeoutMs: 120_000,
      excludeIds: baseline,
    });
    expect(mail.from.email.toLowerCase()).toBe("support@mail.18bit.cn");

    const content = await readAgentMail(mail.message_id);
    const verifyUrl = extractMailUrl(content.body, "/api/auth/verify-email");
    const verify = await e2eFetch(verifyUrl.replace(BASE_URL, ""), {
      headers: { Accept: "text/html" },
    });
    expect([200, 302], `验证链接状态: ${verify.status}`).toContain(verify.status);

    const verified = await userRow(AGENT_EMAIL);
    expect(verified?.email_verified).toBe(true);
    userId = verified?.id ?? "";
    expect(userId.length).toBeGreaterThan(0);

    const trail = await withE2ESql(async (sql) => {
      const rows = await sql<
        { status: string; attempts: number; delivery_status: string | null; message_id: string | null }[]
      >`
        select e.status, e.attempts, l.status as delivery_status, l.message_id
        from auth_email_events e
        left join lateral (
          select status, message_id from email_delivery_logs
          where source = e.source and source_id = e.id
          order by created_at desc limit 1
        ) l on true
        where e.scenario = 'email_verification'
        order by e.created_at desc limit 1
      `;
      return rows[0] ?? null;
    });
    expect(trail?.status).toBe("sent");
    expect(trail?.delivery_status).toBe("accepted");
    expect(trail?.message_id?.length ?? 0).toBeGreaterThan(0);
  }, 180_000);

  it("忘记密码 → 收信取真实 token → 重置成功（旧密码失效/新密码可登录）", async () => {
    const since = new Date(Date.now() - 5_000);
    const baseline = await listAgentMailIds();
    const res = await requestPasswordResetWithRetry(AGENT_EMAIL, `${BASE_URL}/en/auth/reset-password`);
    expect(res.status).toBe(200);

    const mail = await waitForAgentMail({
      to: AGENT_EMAIL,
      subjectIncludes: "重置",
      since,
      timeoutMs: 120_000,
      excludeIds: baseline,
    });
    const content = await readAgentMail(mail.message_id);
    const resetUrl = extractMailUrl(content.body, "/api/auth/reset-password");
    const token = tokenFromUrl(resetUrl);
    expect(token.length).toBeGreaterThan(10);

    const reset = await e2eFetch("/api/auth/reset-password", jsonPostOptions({ newPassword: NEW_PASSWORD, token }));
    expect(reset.status, await reset.clone().text()).toBe(200);

    const oldLogin = await signIn(AGENT_EMAIL, INITIAL_PASSWORD);
    expect(oldLogin.status).toBe(401);
    const newLogin = await signIn(AGENT_EMAIL, NEW_PASSWORD);
    expect(newLogin.status).toBe(200);
    cookie = newLogin.cookie;
    expect(cookie).toContain("better-auth.session_token");
  }, 240_000);

  it("email OTP → 收信取 6 位码 → sign-in/email-otp 建会话", async () => {
    const since = new Date(Date.now() - 5_000);
    const baseline = await listAgentMailIds();
    const sent = await e2eFetch(
      "/api/auth/email-otp/send-verification-otp",
      jsonPostOptions({ email: AGENT_EMAIL, type: "sign-in" }),
    );
    expect(sent.status, await sent.clone().text()).toBe(200);

    const mail = await waitForAgentMail({
      to: AGENT_EMAIL,
      subjectIncludes: "验证码",
      since,
      timeoutMs: 120_000,
      excludeIds: baseline,
    });
    const content = await readAgentMail(mail.message_id);
    const otp = extractOtp(content.body);

    const login = await e2eFetch("/api/auth/sign-in/email-otp", jsonPostOptions({ email: AGENT_EMAIL, otp }));
    expect(login.status, await login.clone().text()).toBe(200);
    const otpCookie = collectSessionCookie(login);
    expect(otpCookie).toContain("better-auth.session_token");
  }, 180_000);

  it("magic link → 收信点击 → 建会话", async () => {
    const since = new Date(Date.now() - 5_000);
    const baseline = await listAgentMailIds();
    const sent = await e2eFetch(
      "/api/auth/sign-in/magic-link",
      jsonPostOptions({ email: AGENT_EMAIL, callbackURL: `${BASE_URL}/zh-CN/dashboard` }),
    );
    expect(sent.status).toBe(200);

    const mail = await waitForAgentMail({
      to: AGENT_EMAIL,
      subjectIncludes: "登录",
      since,
      timeoutMs: 120_000,
      excludeIds: baseline,
    });
    const content = await readAgentMail(mail.message_id);
    const magicUrl = extractMailUrl(content.body, "/magic-link/verify");
    const verify = await e2eFetch(magicUrl.replace(BASE_URL, ""), {
      headers: { Accept: "text/html" },
    });
    expect([200, 302], `magic link 状态: ${verify.status}`).toContain(verify.status);
    expect(collectSessionCookie(verify)).toContain("better-auth.session_token");
  }, 180_000);

  it("删除账号 → 收信点击确认 → 用户级联删除", async () => {
    expect(cookie).toContain("better-auth.session_token");
    const since = new Date(Date.now() - 5_000);
    const baseline = await listAgentMailIds();
    const request = await e2eFetch(
      "/api/auth/delete-user",
      jsonPostOptions({ password: NEW_PASSWORD, callbackURL: `${BASE_URL}/en/` }, cookie),
    );
    expect(request.status, await request.clone().text()).toBe(200);

    const mail = await waitForAgentMail({
      to: AGENT_EMAIL,
      subjectIncludes: "删除",
      since,
      timeoutMs: 120_000,
      excludeIds: baseline,
    });
    const content = await readAgentMail(mail.message_id);
    const deleteUrl = extractMailUrl(content.body, "/delete-user/callback?token=");
    // magic link/OTP 登录可能使旧会话失效；用刚重置的密码重新建会话，确保回调有有效 session
    const fresh = await signIn(AGENT_EMAIL, NEW_PASSWORD);
    expect(fresh.status).toBe(200);
    cookie = fresh.cookie;
    const confirm = await e2eFetch(deleteUrl.replace(BASE_URL, ""), {
      headers: { cookie, Accept: "text/html" },
    });
    expect(confirm.status).toBe(302);

    const remaining = await userRow(AGENT_EMAIL);
    expect(remaining).toBeNull();
    expect(userId.length).toBeGreaterThan(0);
  }, 180_000);
});
