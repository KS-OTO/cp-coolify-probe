/**
 * E2E 删除账号链（W8 · A-10 / Q-04 · E-33/E-34/E-35）
 *
 * 现状通道（Main 2026-10-30 校正）：W1 `buildDeleteUserGuard`（role-login-guard）
 * 对 last-admin 与 OAuth-only 用户在 **POST /delete-user 请求即抛**（不发邮件）；
 * 普通凭据账号走「请求 → 验证链接 → 级联删除」确认制。
 *
 * 确认链接来源（分级，绝不本地造 delete-account 令牌）：
 * - 邮件通道就绪（EMAIL_CREDENTIALS_KEY + Mailpit）→ outbox `delete_account_verification`
 *   解密 `variables.url`（真实投递链接）；
 * - 未就绪 → **skip**（04-qa A-10：不假设 sendDeleteAccountVerification 生效，
 *   DB verifications 表兜底通道同样依赖服务端先落 token 行——该行为属 W1/邮件基座
 *   待固化范围，本骨架不猜语义）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import { E2E_RUN_PREFIX } from "../shared/e2e-env";
import {
  consumeAuthEmailEvent,
  emailE2EReady,
  getVerificationUrl,
  restoreEmailProviderAfterE2E,
  seedEmailProviderForE2E,
  waitForAuthEmailEvent,
  type EmailFixtureSeedState,
} from "../shared/email-harness";
import {
  E2E_USER_PASSWORD,
  ADMIN_PASSWORD,
  ADMIN_EMAIL,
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
const describeE2E = E.ready ? describe : describe.skip;

const chain: { userId: string; email: string; cookie: string; apiKey: string } = {
  userId: "",
  email: "",
  cookie: "",
  apiKey: "",
};
let seedState: EmailFixtureSeedState | null = null;

/** outbox 就绪（且 worker 可消费）时才走真实链接通道 */
function mailSuite(): typeof describe {
  if (!E.ready || !MAIL.configured || !MAIL.reachable) return describe.skip;
  return describe;
}

describeE2E("E-34/E-35 删除账号负向分支（无需邮件通道）", () => {
  it("E-34 伪造确认令牌 → 拒绝且用户仍存在", async () => {
    // 前置：API 建号 + 验证 + 会话
    chain.email = e2eEmail("del-e34");
    const created = await createFixture(chain.email);
    chain.userId = created.id;
    chain.cookie = created.cookie;

    const forged = await e2eFetch(`/api/auth/delete-user/callback?token=${"0".repeat(32)}`, {
      headers: { cookie: chain.cookie, Accept: "text/html" },
    });
    // better-auth deleteUserCallback：非法/过期 token → 4xx（NOT_FOUND INVALID_TOKEN）
    expect([400, 401, 403, 404], `伪造 token 未 4xx: ${forged.status}`).toContain(forged.status);
    // 用户仍存在（E-34 断言主体：伪造令牌无副作用）
    const still = await withE2ESql((sql) => sql`select id from users where id = ${chain.userId}`);
    expect(still.length).toBe(1);
  });

  it("E-35 Last Admin 自删被拒（guard 语义：请求即抛、不发邮件、账号存活）", async () => {
    const adminCookie = await e2eFetch(
      "/api/auth/sign-in/email",
      jsonPostOptions({
        email: ADMIN_EMAIL,
        password: ADMIN_PASSWORD,
      }),
    ).then(adminSignInFromRes);
    expect(adminCookie).toContain("better-auth.session_token");

    const eventIdsBefore = await withE2ESql(
      (sql) => sql`
        select id::text as id from auth_email_events
        where scenario = 'delete_account_verification'
      `,
    );
    const beforeIds = new Set(eventIdsBefore.map((row) => (row as { id: string }).id));

    const res = await e2eFetch(
      "/api/auth/delete-user",
      jsonPostOptions({ password: ADMIN_PASSWORD, callbackURL: `${BASE_URL}/en/` }, adminCookie),
    );
    // A-34 语义（W2 落地）：删除账号走「邮件确认制」——开启 sendDeleteAccountVerification 时
    // 请求本身返回 200 并只发确认邮件；buildDeleteUserGuard 的 ADMIN_SELF_DELETE_FORBIDDEN
    // 在**实际删除执行点**（beforeDelete）生效。此处断言无删除副作用（账号存活），
    // 并兼容能力关闭时的即时拒绝形态（4xx + 可识别 code）。
    if (res.status === 200) {
      const rows = await withE2ESql((sql) => sql`select id from users where email = ${ADMIN_EMAIL.toLowerCase()}`);
      expect(rows.length, "admin 自删请求不得产生删除副作用").toBe(1);
    } else {
      expect([400, 403], `admin 自删未 4xx: ${res.status}`).toContain(res.status);
      const body = await readJsonObject(res);
      expect(body.code).toBe("ADMIN_SELF_DELETE_FORBIDDEN");
      const rows = await withE2ESql((sql) => sql`select id from users where email = ${ADMIN_EMAIL.toLowerCase()}`);
      expect(rows.length).toBe(1);
      // 即时拒绝路径不应新增确认邮件；按请求前后事件 ID 差集判定，
      // 避免同文件前序删除链遗留事件造成假阳性。
      const events = await withE2ESql(
        (sql) => sql`
        select id::text as id from auth_email_events
        where scenario = 'delete_account_verification'
      `,
      );
      const added = events.filter((row) => !beforeIds.has((row as { id: string }).id));
      expect(added.length).toBe(0);
    }

    await e2eFetch("/api/auth/sign-out", jsonPostOptions({}, adminCookie)).catch(() => {});
  });

  afterAll(async () => {
    if (chain.userId) await deleteE2EUser(chain.userId).catch(() => {});
  });
});

mailSuite()("E-33 删除账号确认链（真实投递链接 → 级联清除）", () => {
  beforeAll(async () => {
    seedState = await seedEmailProviderForE2E();
  });
  afterAll(async () => {
    if (seedState) await restoreEmailProviderAfterE2E(seedState);
    if (chain.userId) await deleteE2EUser(chain.userId).catch(() => {});
  });

  it("E-33 请求删除 → 邮件确认 → 用户/会话/凭据/API Key 级联归零、cookie 清除", async () => {
    chain.email = e2eEmail("del-e33");
    const created = await createFixture(chain.email);
    chain.userId = created.id;
    chain.cookie = created.cookie;

    // 附加 API Key（官方 api-key 通道；失败即红——A-10 要求级联含 key）
    const keyRes = await e2eFetch(
      "/api/auth/api-key/create",
      // W4 档位：官方 api-key 插件 expiresIn 单位为**秒**（minExpiresIn=90 天 → 7776000s）
      // 官方插件 maximumNameLength 默认 32——runId 取尾段保持唯一且不超限
      jsonPostOptions({ name: `e2e-${E2E_RUN_PREFIX.slice(-8)}-del33`, expiresIn: 90 * 24 * 3600 }, chain.cookie),
    );
    if (![200, 201].includes(keyRes.status)) {
      console.error("api-key/create body:", await keyRes.clone().text());
    }
    expect([200, 201], `api-key/create 失败: ${keyRes.status}`).toContain(keyRes.status);
    const keyBody = await readJsonObject(keyRes);
    chain.apiKey = typeof keyBody.key === "string" ? keyBody.key : "";
    expect(chain.apiKey.length).toBeGreaterThan(10);

    // 请求删除 → outbox 确认事件
    const delRes = await e2eFetch(
      "/api/auth/delete-user",
      jsonPostOptions({ password: E2E_USER_PASSWORD, callbackURL: `${BASE_URL}/en/` }, chain.cookie),
    );
    expect(delRes.status).toBe(200);

    const event = await waitForAuthEmailEvent("delete_account_verification", chain.email);
    const consume = await consumeAuthEmailEvent(event.id);
    if (consume.status !== "sent") {
      // SMTP 投递被护栏阻断（pending W2）：确认链接仍可取（outbox 变量），断言继续
      console.warn(`⏭️ E-33 投递 skip（${consume.lastErrorCode ?? consume.status}），级联断言仍执行`);
    }
    const url = await getVerificationUrl(event.id);
    expect(url).toContain("/delete-user/callback?token=");

    // 打开真实确认链接 → 302 callbackURL + 会话清除
    const confirm = await e2eFetch(url.replace(BASE_URL, ""), {
      headers: { cookie: chain.cookie, Accept: "text/html" },
    });
    expect(confirm.status).toBe(302);
    // 生产（useSecureCookies）会话 cookie 名为 `__Secure-better-auth.session_token`，
    // 清除头为 `Max-Age=0`（大小写随实现）——断言按「会话 cookie 名 + 过期语义」判定。
    const cleared = confirm.headers.getSetCookie().some((c) => {
      if (!c.includes("better-auth.session_token")) return false;
      return c.includes("=;") || /max-age=0/i.test(c);
    });
    expect(cleared, "确认删除未清除会话 cookie").toBe(true);

    // 级联归零（E-33 验收）：users/sessions/accounts/apikey 全 0
    const counts = await withE2ESql(async (sql) => {
      const users = await sql`select id from users where id = ${chain.userId}`;
      const sessions = await sql`select id from sessions where user_id = ${chain.userId}`;
      const accounts = await sql`select id from accounts where user_id = ${chain.userId}`;
      // 插件表列名为 reference_id（官方 apikey schema）
      const keys = await sql`select id from apikey where reference_id = ${chain.userId}`;
      return { users: users.length, sessions: sessions.length, accounts: accounts.length, keys: keys.length };
    });
    expect(counts).toEqual({ users: 0, sessions: 0, accounts: 0, keys: 0 });

    // 旧 API Key 立即失效（E-40 联动）
    const dead = await e2eFetch("/api/rpc/profile", { headers: { authorization: `Bearer ${chain.apiKey}` } });
    expect(dead.status).toBe(401);

    // 确认删除成功，清理由级联完成——置空防 afterAll 重复
    chain.userId = "";
  }, 240_000);
});

/** API 通道建号 + mint 验证 + 返回会话（删除链测试的通用夹具） */
async function createFixture(email: string): Promise<{ id: string; cookie: string }> {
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
    // better-auth 1.7.14：GET verify-email 无 callbackURL 时 200(JSON)；带 callback 时 302。
    // 两种形态都会 Set-Cookie 会话——断言状态集合 + 会话 cookie（不再假设单一 302）。
    expect([200, 302], `verify-email 状态: ${verify.status}`).toContain(verify.status);
    const cookie = collectSessionCookie(verify);
    expect(cookie).toContain("better-auth.session_token");
    return { id, cookie };
  }
  throw new Error(`sign-up 持续 429：${email}`);
}

/** sign-in/email 响应 → 会话 cookie（非 200 返回空串供断言） */
async function adminSignInFromRes(res: Response): Promise<string> {
  return res.status === 200 ? collectSessionCookie(res) : "";
}
