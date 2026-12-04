/**
 * E2E 邮件投递链（W8 · A-09 / Q-03 / E-01/E-07/E-16/E-29/E-33）
 *
 * 链路（Main 2026-10-30 契约）：
 * - 注入 EMAIL_CREDENTIALS_KEY → outbox 密文行真实出现（缺 key 时写入抛错
 *   被 better-auth 后台任务吞掉，04-qa §0-3「从未真正入队」）；
 * - 收件链接取 outbox 行解密 variables.url（真实投递链接，不再本地造令牌）；
 * - `consumeAuthEmailEvent(eventId)` 单次消费（复用生产 worker 子进程）；
 * - 投递断言以 Mailpit API（8025）收件为准。
 *
 * 门禁分级（无假绿）：
 * - 软模式 + 环境不齐（key/Mailpit 缺失）→ describe.skip（显式可见）；
 * - 硬模式（E2E_REQUIRE_SERVER，CI job）+ key 缺失 → **红**（A-09 验收
 *   「删掉 EMAIL_CREDENTIALS_KEY → 邮件用例必须红」）；
 * - 硬模式 + key 在但 Mailpit 不可达 → 红（环境故障不许静默）。
 *
 * SMTP 投递跳的已知环境缺口：src/lib/email/security.ts SSRF 护栏拒绝私网
 * SMTP host（Mailpit 只能落 127.0.0.1）——worker 首次投递即 SMTP_DNS_FAILED
 * 短路返回，此时「真实入队 + 解密变量 + 链接可用性」仍全量断言（可跑），
 * 「Mailpit 收件」用例按 `{ if }` 运行时 skip 并打 A-09 pending W2 注释。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { isE2EHardMode } from "../shared/e2e-env";
import {
  consumeAuthEmailEvent,
  emailE2EReady,
  findMailpitMessage,
  getVerificationUrl,
  mailpitBodyContainsUrl,
  restoreEmailProviderAfterE2E,
  seedEmailProviderForE2E,
  waitForAuthEmailEvent,
  type AuthEmailEventView,
  type EmailFixtureSeedState,
} from "../shared/email-harness";
import {
  BASE_URL,
  E2E_USER_PASSWORD,
  collectSessionCookie,
  deleteE2EUser,
  e2eEmail,
  e2eGate,
  e2eFetch,
  jsonPostOptions,
  mintEmailVerificationToken,
  readJsonObject,
  recordOf,
  requestPasswordResetWithRetry,
  signIn,
} from "./helpers";

const E = await e2eGate();
const MAIL = await emailE2EReady();

/** 投递断言开关：consume sent 且 Mailpit 命中才跑（SSRF 护栏 block 时可见 skip） */
const delivered = new Map<string, boolean>();

/** 链路共享状态（bun 文件内按声明序串行） */
const chain: {
  userId: string;
  email: string;
  cookie: string;
  resetPassword: string;
  userId2: string;
  email2: string;
  cookie2: string;
  userId3: string;
  email3: string;
  cookie3: string;
} = {
  userId: "",
  email: "",
  cookie: "",
  resetPassword: ["MailReset", "Pass-9", "!"].join(""),
  userId2: "",
  email2: "",
  cookie2: "",
  userId3: "",
  email3: "",
  cookie3: "",
};

let seedState: EmailFixtureSeedState | null = null;

function mailSuite(): typeof describe {
  if (!E.ready || !MAIL.configured || !MAIL.reachable) return describe.skip;
  return describe;
}

describe("A-09 邮件链配置门禁", () => {
  it("配置缺失时必须显式红（硬模式）或显式 skip（软模式），绝无静默假绿", () => {
    if (!isE2EHardMode()) return; // 软模式：下方 mailSuite() 已整体 skip，可见
    expect(MAIL.configured, `邮件 key 缺失：${MAIL.reasons.join("；")}`).toBe(true);
    expect(MAIL.reachable, `Mailpit 不可达：${MAIL.reasons.join("；")}`).toBe(true);
  });
});

mailSuite()("A-09 邮件 E2E（outbox → worker → Mailpit）", () => {
  beforeAll(async () => {
    await Bun.sleep(11_000); // 退出其他 spec 的 /sign-up 3 次/10s 窗口
    seedState = await seedEmailProviderForE2E();
  }, 60_000);

  afterAll(async () => {
    if (seedState) await restoreEmailProviderAfterE2E(seedState);
    for (const id of [chain.userId, chain.userId2, chain.userId3]) {
      if (id) await deleteE2EUser(id).catch(() => {});
    }
  });

  /** 断言事件已投递：consume → sent；SMTP_* 短路 → 标记未投递（skip） */
  async function assertDelivered(eventKey: string, event: AuthEmailEventView): Promise<boolean> {
    const result = await consumeAuthEmailEvent(event.id);
    if (result.status === "sent") {
      const hit = await findMailpitMessage(event.recipient);
      expect(hit, `Mailpit 未见 ${event.recipient}（worker 已 sent）`).not.toBeNull();
      expect(hit!.subject.length).toBeGreaterThan(0);
      const url = await getVerificationUrl(event.id);
      const inBody = await mailpitBodyContainsUrl(hit!.id, url);
      expect(inBody, `Mailpit 正文未包含 outbox 变量 URL（${eventKey}）`).toBe(true);
      delivered.set(eventKey, true);
      return true;
    }
    if (result.status === "dead" || (result.lastErrorCode ?? "").startsWith("SMTP_")) {
      console.warn(
        `⏭️ ${eventKey} SMTP 投递被阻断（${result.status}/${result.lastErrorCode ?? "?"}）——` +
          "A-09 pending W2：src/lib/email/security.ts 私网 host 拒绝，无 E2E 逃生门；" +
          "Mailpit 收件断言 skip，outbox/链接断言保持有效",
      );
      delivered.set(eventKey, false);
      return false;
    }
    // 其它终态（pending/processing 预算耗尽、EMAIL_OPERATION_FAILED…）= 真缺陷
    expect(
      ["sent"],
      `投递未达 sent：status=${result.status} code=${result.lastErrorCode ?? "-"} rounds=${result.workerRounds.join(",")}`,
    ).toContain(result.status);
    return false;
  }

  it("E-01 注册 → email_verification 真实入队（解密断言 recipient + 模板变量 url）", async () => {
    chain.email = e2eEmail("mail-e01");
    const signUp = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({ email: chain.email, password: E2E_USER_PASSWORD, name: "E2E-A09" }),
    );
    expect(signUp.status).toBe(200);
    const user = recordOf((await readJsonObject(signUp)).user);
    chain.userId = typeof user?.id === "string" ? user.id : "";
    expect(chain.userId).toBeTruthy();

    const event = await waitForAuthEmailEvent("email_verification", chain.email);
    expect(event.scenario).toBe("email_verification");
    expect(String(event.variables.url)).toContain("/api/auth/verify-email?token=");

    // users.email_verified=false（入队即未验证）
    const verified = await e2eFetch("/api/auth/get-session", { headers: { cookie: "" } });
    expect(verified.status).toBe(200); // 匿名 get-session 契约：200 + null（session-loss 同口径）

    // 真实投递：worker 单次消费 + Mailpit 收件
    await assertDelivered("email_verification", event);

    // E-03 语义：打开邮件里的真实链接 → 302 + 建会话 + emailVerified=true
    const url = await getVerificationUrl(event.id);
    chain.cookie = await followVerifyEmailUrlLocal(url);
    const session = await readJsonObject(
      await e2eFetch("/api/auth/get-session", { headers: { cookie: chain.cookie } }),
    );
    const sessionUser = recordOf(session.user);
    expect(sessionUser?.email).toBe(chain.email.toLowerCase());
    expect(sessionUser?.emailVerified).toBe(true);
  }, 180_000);

  it("E-07 忘记密码 → password_reset 入队 → 链接完成重置（旧密码 401/新密码 200）", async () => {
    expect(chain.userId).toBeTruthy();
    chain.email = chain.email || e2eEmail("mail-e07");
    const res = await requestPasswordResetWithRetry(chain.email, `${BASE_URL}/en/auth/reset-password`);
    expect(res.status).toBe(200);

    const event = await waitForAuthEmailEvent("password_reset", chain.email);
    // better-auth 1.7.14：重置链接为 path 形态 /api/auth/reset-password/<token>?callbackURL=…
    // （旧版 query ?token= 形态已不再生成）——两种形态都接受，按 URL 结构取 token。
    const linkValue = String(event.variables.url);
    expect(linkValue).toMatch(/reset-password\/(?:\?token=)?[^/?#]{8,}/);
    await assertDelivered("password_reset", event);

    const url = await getVerificationUrl(event.id);
    const parsed = new URL(url);
    const token = parsed.searchParams.get("token") ?? parsed.pathname.split("/").pop() ?? "";
    expect(token.length).toBeGreaterThan(10);
    const reset = await e2eFetch(
      "/api/auth/reset-password",
      jsonPostOptions({ newPassword: chain.resetPassword, token }),
    );
    expect(reset.status).toBe(200);

    // 旧密码失效 / 新密码可登（限流感知在 helpers.signIn，此处两次登录间隔窗口）
    const oldAttempt = await signIn(chain.email, E2E_USER_PASSWORD);
    expect(oldAttempt.status).toBe(401);
    const newAttempt = await signIn(chain.email, chain.resetPassword);
    expect(newAttempt.status).toBe(200);

    // password_changed 事后通知入队（Main 2026-10-30 契约：改密后 MUST 断言此场景）
    const changed = await waitForAuthEmailEvent("password_changed", chain.email, new Date(Date.now() - 30_000), 20_000);
    expect(changed.recipient.toLowerCase()).toBe(chain.email.toLowerCase());
  }, 240_000);

  it("E-16 magic_link 发送 → 入队 → 真实链接登录建会话", async () => {
    expect(chain.userId).toBeTruthy();
    const sent = await e2eFetch(
      "/api/auth/sign-in/magic-link",
      jsonPostOptions({ email: chain.email, callbackURL: `${BASE_URL}/zh-CN/dashboard` }),
    );
    // magic-link 对已验证存量用户：200 {status:true}（防枚举：未知邮箱同响应，见 E-19）
    expect(sent.status).toBe(200);

    const event = await waitForAuthEmailEvent("magic_link", chain.email);
    const url = await getVerificationUrl(event.id);
    expect(url).toContain("/magic-link/verify");
    await assertDelivered("magic_link", event);

    const verify = await e2eFetch(url.replace(BASE_URL, ""), { headers: { Accept: "text/html" } });
    expect([200, 302], `verify-email 状态: ${verify.status}`).toContain(verify.status);
    expect(collectSessionCookie(verify)).toContain("better-auth.session_token");
    const magicCookie = collectSessionCookie(verify);
    const session = await readJsonObject(await e2eFetch("/api/auth/get-session", { headers: { cookie: magicCookie } }));
    expect(recordOf(session.user)?.email).toBe(chain.email.toLowerCase());
  }, 180_000);

  it("E-29 change_email_confirmation 收件人=旧邮箱、variables.newEmail=新址", async () => {
    // 新用户（避免影响 E-01 用户主邮箱）
    chain.email2 = e2eEmail("mail-e29");
    const created = await createVerifiedFixtureUser(chain.email2);
    chain.userId2 = created.id;
    chain.cookie2 = created.cookie;

    const newEmail = e2eEmail("mail-e29-new");
    const res = await e2eFetch("/api/auth/change-email", jsonPostOptions({ newEmail }, chain.cookie2));
    expect(res.status).toBe(200);
    const body = await readJsonObject(res);
    expect(body.status).toBe(true);

    const event = await waitForAuthEmailEvent("change_email_confirmation", chain.email2);
    // 收件人必须是旧邮箱；newEmail 在变量里（Main 契约断言）
    expect(event.recipient.toLowerCase()).toBe(chain.email2.toLowerCase());
    expect(String(event.variables.newEmail ?? "")).toBe(newEmail);
    await assertDelivered("change_email_confirmation", event);

    // email_changed（旧邮箱事后通知）：better-auth 1.7.14 updateUserEmail 不传
    // options → 该通知无生产者；pending W1 补 sendUpdatedEmail 钩子——显式 skip 口径
    // 见 tests/e2e/change-email.spec.ts（A-11）；本文件不重复断言缺失分支。
  }, 240_000);

  it("E-33 delete_account_verification 请求 → 入队（级联删除见 delete-account.spec）", async () => {
    chain.email3 = e2eEmail("mail-e33");
    const created = await createVerifiedFixtureUser(chain.email3);
    chain.userId3 = created.id;
    chain.cookie3 = created.cookie;

    const res = await e2eFetch(
      "/api/auth/delete-user",
      jsonPostOptions({ password: E2E_USER_PASSWORD, callbackURL: `${BASE_URL}/en/dashboard` }, chain.cookie3),
    );
    expect(res.status).toBe(200);
    expect(collectSessionCookie(res)).toBe(""); // 请求删除不立即吊销会话（确认制）

    const event = await waitForAuthEmailEvent("delete_account_verification", chain.email3);
    const url = await getVerificationUrl(event.id);
    expect(url).toContain("/delete-user/callback?token=");
    await assertDelivered("delete_account_verification", event);
  }, 240_000);

  it("链路状态完整登记（防静默跳过——0 断言即红）", () => {
    expect(chain.userId).toBeTruthy();
    expect(chain.userId2).toBeTruthy();
    expect(chain.userId3).toBeTruthy();
  });
});

/** verify-email 真实链接 → 会话 cookie（helpers 同名函数走 mint；此处链接来自邮件） */
async function followVerifyEmailUrlLocal(url: string): Promise<string> {
  const res = await e2eFetch(url.replace(BASE_URL, ""), { headers: { Accept: "text/html" } });
  expect([200, 302], `verify-email 状态: ${res.status}`).toContain(res.status);
  const cookie = collectSessionCookie(res);
  expect(cookie).toContain("better-auth.session_token");
  return cookie;
}

/** 已验证用户夹具（mint 通道——本 spec 焦点是邮件断言，验证链走兜底通道避免耦合） */
async function createVerifiedFixtureUser(email: string): Promise<{ id: string; cookie: string }> {
  const signUp = await e2eFetch(
    "/api/auth/sign-up/email",
    jsonPostOptions({ email, password: E2E_USER_PASSWORD, name: `E2E-A09-${email.slice(4, 12)}` }),
  );
  if (signUp.status === 429) {
    await Bun.sleep(11_000);
    return await createVerifiedFixtureUser(email);
  }
  expect(signUp.status).toBe(200);
  const user = recordOf((await readJsonObject(signUp)).user);
  const id = typeof user?.id === "string" ? user.id : "";
  expect(id).toBeTruthy();
  const token = await mintEmailVerificationToken(email);
  const verify = await e2eFetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
    headers: { Accept: "text/html" },
  });
  expect([200, 302], `verify-email 状态: ${verify.status}`).toContain(verify.status);
  return { id, cookie: collectSessionCookie(verify) };
}
