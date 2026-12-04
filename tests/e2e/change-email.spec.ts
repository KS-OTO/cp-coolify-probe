/**
 * E2E 修改邮箱链（W8 · A-11 / Q-05 · E-29/E-30）
 *
 * 账号接管面守护（04-qa §3 #17）：双确认流（旧邮箱确认 → 新邮箱验证）、
 * 防枚举（目标已存在时 `{status:true}` 不发真正确认）、确认前邮箱不变。
 *
 * 确认链接来源（Main 2026-10-30 契约，绝不本地造令牌）：
 * - 邮件通道就绪 → outbox `change_email_confirmation` / 第二跳 `email_verification`
 *   （recipient=新址）解密 variables.url；
 * - 未就绪（软模式）→ **skip**（04-qa A-11 验收依赖真实投递链）。
 *
 * changeEmail 配置：`enabled=Boolean(emailOutbox)` + `sendChangeEmailConfirmation`
 * （config.ts:271-278 装配）；会话须 fresh（sensitiveSessionMiddleware，
 * 现 freshAge=900s——夹具建号后立即操作，窗口内）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  emailE2EReady,
  restoreEmailProviderAfterE2E,
  seedEmailProviderForE2E,
  waitForAuthEmailEvent,
  type EmailFixtureSeedState,
} from "../shared/email-harness";
import {
  E2E_USER_PASSWORD,
  BASE_URL,
  collectSessionCookie,
  deleteE2EUser,
  e2eEmail,
  e2eGate,
  e2eFetch,
  jsonPostOptions,
  mintEmailVerificationToken,
  readJsonObject,
  recordOf,
} from "./helpers";

const E = await e2eGate();
const MAIL = await emailE2EReady();

function mailSuite(): typeof describe {
  if (!E.ready || !MAIL.configured || !MAIL.reachable) return describe.skip;
  return describe;
}

const chain: { userId: string; email: string; cookie: string; userIdB: string; emailB: string } = {
  userId: "",
  email: "",
  cookie: "",
  userIdB: "",
  emailB: "",
};
let seedState: EmailFixtureSeedState | null = null;

mailSuite()("E-29/E-30 修改邮箱双确认链", () => {
  beforeAll(async () => {
    await Bun.sleep(11_000); // 退出共享 /sign-up 窗口
    seedState = await seedEmailProviderForE2E();
  }, 60_000);

  afterAll(async () => {
    if (seedState) await restoreEmailProviderAfterE2E(seedState);
    for (const id of [chain.userId, chain.userIdB]) {
      if (id) await deleteE2EUser(id).catch(() => {});
    }
  });

  it("E-29 提交新邮箱 → 旧邮箱确认邮件 → 新邮箱验证邮件 → 邮箱变更", async () => {
    chain.email = e2eEmail("ce-user");
    const created = await createVerifiedFixture(chain.email);
    chain.userId = created.id;
    chain.cookie = created.cookie;
    const newEmail = e2eEmail("ce-target");

    const res = await e2eFetch("/api/auth/change-email", jsonPostOptions({ newEmail }, chain.cookie));
    expect(res.status).toBe(200);
    const body = await readJsonObject(res);
    expect(body.status).toBe(true);

    // 第一跳：旧邮箱收确认邮件；recipient=旧邮箱、variables.newEmail=新址（Main 契约）
    const confirm = await waitForAuthEmailEvent("change_email_confirmation", chain.email);
    expect(confirm.recipient.toLowerCase()).toBe(chain.email.toLowerCase());
    expect(String(confirm.variables.newEmail)).toBe(newEmail);

    // 确认前 users.email 不变
    const before = await withE2ESql((sql) => sql`select email from users where id = ${chain.userId}`);
    expect(String(before[0]?.email).toLowerCase()).toBe(chain.email.toLowerCase());

    // 打开确认链接（带旧邮箱会话——verify-email 内部校验 session.user.email === parsed.email）
    const confirmUrl = String(confirm.variables.url);
    expect(confirmUrl).toContain("/api/auth/verify-email?token=");
    const hop1 = await e2eFetch(confirmUrl.replace(BASE_URL, ""), {
      headers: { cookie: chain.cookie, Accept: "text/html" },
    });
    // change-email-confirmation 分支：触发第二封邮件；url 自带 callbackURL="/" →
    // 200 {status:true}（无 redirect 配置）或 302 "/"（仓库邮件链接带 callbackURL）
    expect([200, 302], `确认跳状态异常: ${hop1.status}`).toContain(hop1.status);

    // 第二跳：新邮箱收验证邮件（scenario=email_verification，recipient=新址）
    const verifyNew = await waitForAuthEmailEvent("email_verification", newEmail, new Date(Date.now() - 60_000));
    expect(verifyNew.recipient.toLowerCase()).toBe(newEmail);

    // 打开新邮箱验证链接 → 邮箱真正变更 + 会话迁移到新址
    const hop2Url = String(verifyNew.variables.url);
    const hop2 = await e2eFetch(hop2Url.replace(BASE_URL, ""), {
      headers: { cookie: chain.cookie, Accept: "text/html" },
    });
    expect([200, 302], `验证跳状态异常: ${hop2.status}`).toContain(hop2.status);
    const after = await withE2ESql((sql) => sql`select email, email_verified from users where id = ${chain.userId}`);
    expect(String(after[0]?.email).toLowerCase()).toBe(newEmail);
    expect(Boolean(after[0]?.email_verified)).toBe(true);
  }, 240_000);

  it("E-30 目标邮箱已存在 → 防枚举 {status:true} 且不发真正确认", async () => {
    expect(chain.userId).toBeTruthy();
    // 第二账号（B）作为「已存在目标」
    chain.emailB = e2eEmail("ce-exists-b");
    const b = await createVerifiedFixture(chain.emailB);
    chain.userIdB = b.id;

    // A 会话（可能已被 E-29 迁移到 newEmail——重新登录取当前地址会话）
    const aEmailRow = await withE2ESql((sql) => sql`select email from users where id = ${chain.userId}`);
    const aEmail = String(aEmailRow[0]?.email);
    const reSignIn = await e2eFetch(
      "/api/auth/sign-in/email",
      jsonPostOptions({ email: aEmail, password: E2E_USER_PASSWORD }),
    );
    expect(reSignIn.status).toBe(200);
    const freshCookie = collectSessionCookie(reSignIn);
    expect(freshCookie).toContain("better-auth.session_token");

    const res = await e2eFetch("/api/auth/change-email", jsonPostOptions({ newEmail: chain.emailB }, freshCookie));
    expect(res.status).toBe(200);
    const body = await readJsonObject(res);
    expect(body.status).toBe(true); // 不泄露「邮箱已存在」

    // 不发真正确认：窗口内无新 change_email_confirmation 事件（recipient=A 当前邮箱）
    const events = await withE2ESql(async (sql) => {
      const rows = await sql`
        select id, recipient_encrypted from auth_email_events
        where scenario = 'change_email_confirmation' and created_at > now() - interval '20 seconds'
      `;
      // 逐行解密收件人（密文无法 WHERE 匹配）
      const { decryptEmailPayload, authEmailRecipientContext } = await import("../shared/email-harness");
      const recipients = await Promise.all(
        rows.map(
          async (r) =>
            await decryptEmailPayload(String(r.recipient_encrypted), authEmailRecipientContext(String(r.id))),
        ),
      );
      return recipients.filter((r) => r.toLowerCase() === aEmail.toLowerCase());
    });
    expect(events.length).toBe(0);

    // 原邮箱不变
    const unchanged = await withE2ESql((sql) => sql`select email from users where id = ${chain.userId}`);
    expect(String(unchanged[0]?.email)).toBe(aEmail);
  }, 240_000);
});

/** 无邮件环境的负向补充：disabled 配置语义由单测覆盖（W1 config.test），
 * 本文件不重复；缺 key 时上方 mailSuite 整体 skip（A-11 验收=邮件链真实）。 */
describe("A-11 邮箱变更缺件门禁（软模式可见）", () => {
  it("软模式缺邮件配置 → 显式记录（不假绿）", () => {
    if (E.ready && MAIL.configured && MAIL.reachable) return;
    console.warn(
      `⏭️ A-11 E-29/E-30 skip：邮件通道未就绪（${[...E.reasons, ...MAIL.reasons].join("；") || "Mailpit 不可达"}）`,
    );
  });
});

/** API 建号 + mint 验证（夹具，与 delete-account.spec 同通道） */
async function createVerifiedFixture(email: string): Promise<{ id: string; cookie: string }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({ email, password: E2E_USER_PASSWORD, name: `E2E-${email.slice(4, 10)}` }),
    );
    if (res.status === 429) {
      await Bun.sleep(11_000);
      continue;
    }
    expect(res.status).toBe(200);
    const user = recordOf((await readJsonObject(res)).user);
    const id = typeof user?.id === "string" ? user.id : "";
    expect(id).toBeTruthy();
    const token = await mintEmailVerificationToken(email);
    const verify = await e2eFetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
      headers: { Accept: "text/html" },
    });
    expect([200, 302], `verify-email 状态: ${verify.status}`).toContain(verify.status);
    return { id, cookie: collectSessionCookie(verify) };
  }
  throw new Error(`sign-up 持续 429：${email}`);
}
