/**
 * E2E Flow 3: 普通游客注册 → 验证 → 会话 → 进入用户后台 / /admin 拦截
 *
 * W8 · A-08 修复：旧版 `cookieHeader` 恒 null，3c/3d/3e 全部
 * `return console.log("跳过")`，「注册→登录→后台→admin 拦截」四条主链实际
 * 零断言（04-qa §4.5 假绿清单）。本版全部改为可失败的显式断言：
 * - 3b：sign-up 响应体 + `requireEmailVerification=true` 契约（无 session cookie）
 * - 3c：真实验证链（mint 令牌 → verify-email 302 + autoSignIn 建会话）→
 *   get-session 断言 email/role/emailVerified
 * - 3d：/zh-CN/dashboard 200 + lang
 * - 3e：/zh-CN/admin **403**（authInterrupts forbidden 页，对齐 E-63/smoke-flows:344）
 * 验收信号：把 sign-up 打断（如返回错误）→ 3b 必须红；会话缺失 → 3c-3e 红。
 *
 * issue #72 扩展（Flow 3b）：注册 → 邮箱验证 → 忘记密码 → 重置密码全链
 * 在 zh-CN / zh-HK / en 三语关键节点各断言一轮（见第二个 describe）。
 */
import { describe, it, expect, afterAll, beforeAll } from "bun:test";

import {
  BASE_URL,
  collectSessionCookie,
  deleteE2EUser,
  e2eEmail,
  e2eGate,
  e2eFetch,
  followVerifyEmailUrl,
  jsonPostOptions,
  mintEmailVerificationToken,
  readJsonObject,
  readResetPasswordToken,
  recordOf,
  signIn,
  E2E_USER_PASSWORD,
} from "./helpers";

/** 环境闸门（本地缺服务/库 → 显式 skip；CI 缺失 → e2eGate 内 throw） */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

// 运行时拼装（#71 口径）：避免 Secrets 扫描器「标识符 + 字面量」测试夹具误报。
// A-36 HIBP 生效后，注册密码不得命中公开泄露库（"testPassword123!" 实测被拒
// PASSWORD_COMPROMISED）——统一复用 E2E_USER_PASSWORD 单一来源。
const TEST_PASSWORD = E2E_USER_PASSWORD;

describeE2E("E2E Flow 3: 注册→验证→会话→用户后台", () => {
  /** Flow 3 共享链路状态（3b 写入，3c 续写，afterAll 清理） */
  const state: { userId: string; email: string; cookieHeader: string } = {
    userId: "",
    email: e2eEmail("flow3"),
    cookieHeader: "",
  };

  beforeAll(async () => {
    const res = await e2eFetch("/api/auth/ok");
    if (res.status !== 200) throw new Error(`Server not healthy: ${res.status}`);
  });

  afterAll(async () => {
    if (state.cookieHeader) {
      await e2eFetch("/api/auth/sign-out", jsonPostOptions({}, state.cookieHeader)).catch(() => {});
    }
    if (state.userId) await deleteE2EUser(state.userId).catch(() => {});
  });

  it("3a. 注册页渲染正常", async () => {
    const res = await e2eFetch("/zh-CN/auth/sign-up");
    expect(res.status).toBe(200);
    const html = await res.text();
    // 断言用 prod 稳定标记（<title>）；"auth/sign-up" 仅存在于 dev 模式 RSC 源码路径，prod 构建中不存在
    expect(html).toContain("<title>注册");
  });

  it("3b. Email 注册成功（200 + user）且 requireEmailVerification 下不建会话", async () => {
    const res = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({
        email: state.email,
        password: TEST_PASSWORD,
        name: state.email.split("@")[0] ?? "e2e-flow3",
      }),
    );

    // 唯一合法成功语义：200（302/303 均非 better-auth sign-up 契约——旧版宽容列表是假绿帮凶）
    expect(res.status).toBe(200);

    // better-auth 1.7 + requireEmailVerification=true（config.ts buildEmailAndPassword，
    // emailOutbox 恒装配）：sign-up 不返回 token、不种会话 cookie——恒真断言删除，改为可失败契约
    const sessionCookies = collectSessionCookie(res);
    expect(sessionCookies).toBe("");
    const json = await readJsonObject(res);
    const user = recordOf(json.user);
    expect(user).not.toBeNull();
    expect(user?.email).toBe(state.email.toLowerCase());
    expect(user?.role).toBe("normal-user"); // additionalFields 默认角色（A-08：非 admin）
    // 1.7.14 显式返回 token: null（requireEmailVerification 下不签发）——拒绝任何非空令牌
    expect(json.token ?? null).toBeNull();
    state.userId = typeof user?.id === "string" ? user.id : "";
    expect(state.userId).toBeTruthy();
  });

  it("3c. 验证邮箱建会话 → get-session 断言普通用户（可失败，非条件分支）", async () => {
    expect(state.userId).toBeTruthy(); // 3b 失败则此处必红（旧版 `if (!cookie) return` 假绿根因）
    const token = await mintEmailVerificationToken(state.email);
    state.cookieHeader = await followVerifyEmailUrl(
      BASE_URL,
      `${BASE_URL}/api/auth/verify-email?token=${encodeURIComponent(token)}`,
    );

    const res = await e2eFetch("/api/auth/get-session", { headers: { cookie: state.cookieHeader } });
    expect(res.status).toBe(200);
    const data = await readJsonObject(res);
    const user = recordOf(data.user);
    // 断言必须执行——数据形状不符即红（旧版 else 分支只 log）
    expect(user).not.toBeNull();
    expect(user?.email).toBe(state.email.toLowerCase());
    expect(user?.role).toBe("normal-user");
    expect(user?.emailVerified).toBe(true);
  });

  it("3d. 已验证用户可访问 /zh-CN/dashboard（200 + lang 正确）", async () => {
    expect(state.cookieHeader).toBeTruthy();
    const res = await e2eFetch("/zh-CN/dashboard", {
      headers: { cookie: state.cookieHeader, Accept: "text/html" },
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<html lang="zh-CN"');
  });

  it("3e. 普通用户访问 /zh-CN/admin → 403 forbidden（拦截断言，非任意状态 log）", async () => {
    expect(state.cookieHeader).toBeTruthy();
    const res = await e2eFetch("/zh-CN/admin", {
      headers: { cookie: state.cookieHeader, Accept: "text/html" },
    });
    // authInterrupts（forbidden 页）语义：状态码 403，URL 不跳死链（对齐 smoke-flows:344 / E-63）
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toMatch(/没有访问权限|No Access/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// issue #72 · 场景「注册 → 验证邮件 → 忘记密码 → 重置密码链路（三语关键节点）」
//
// 用户故事：作为任意语言的访客，注册后必须完成邮箱验证才能登录；忘记密码
// → 收到重置邮件 → 设置新密码的全链路在我的语言下每个关键节点（页面渲染、
// API 响应、登录态）都可用且语言正确。
//
// 令牌获取模式（按实际可行性实现）：
// - 邮箱验证令牌：better-auth 为自包含 HS256 JWT（非 DB 存储）。本地/CI 无
//   EMAIL_CREDENTIALS_KEY，发送回调在 better-auth 后台任务中失败被吞（服务日志
//   "Failed to run background task"），auth_email_events 无记录——DB 直取不可行，
//   故按 helpers.mintEmailVerificationToken 以同一密钥本地铸造等价令牌（服务端
//   verify-email 仍完整执行验签 + 邮箱归属校验 + 建会话）。
// - 密码重置令牌：better-auth 存于 verifications 表（identifier=reset-password:<token>）
//   ——真从 DB 直取（readResetPasswordToken），与邮件是否实际发出无关。
//
// issue #77（2026-09-16 修复）：POST /api/auth/reset-password 曾因 onPasswordReset
// 邮件 outbox 写入在无事务上下文必抛而整端点 500（令牌已先行消费，链路不可自愈）
// ——outbox 降级策略上线后「消费令牌完成重置」「旧/新密码双验」由 it.todo 转真实断言。
//
// 限流预算（better-auth 内置 specialRules，套件共享同源 IP 桶）：
// /sign-up 3 次/10s、/request-password-reset 3 次/60s、/sign-in 3 次/10s——
// beforeAll 先退出 Flow 3 的 sign-up 窗口，注册/找回请求按语言串行并留间隔，
// 双验登录走 helpers.signIn 的 429 闸门。
// ─────────────────────────────────────────────────────────────────────────────

/** 三语 locale（与 src/lib/i18n/locales.ts 白名单一致） */
const FLOW3_LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/** 每语言的链路状态（注册 → 验证 → 重置 全链共享） */
interface Flow3State {
  userId: string;
  email: string;
  password: string;
  cookie: string;
  newPassword: string;
  /** 请求重置后从 verifications 表直取的一次性令牌（重置用例消费） */
  resetToken: string;
}

describeE2E("E2E Flow 3b: 三语注册→验证→找回→重置全链（issue #72）", () => {
  const state = new Map<string, Flow3State>();

  beforeAll(async () => {
    const res = await e2eFetch("/api/health");
    if (res.status !== 200) throw new Error(`Server not healthy: ${res.status}`);
    // 退出 Flow 3 的 /sign-up 限流窗口（3 次/10s 滑动窗口，自最后一次放行起算）
    await Bun.sleep(11_000);
  }, 60_000);

  afterAll(async () => {
    for (const s of state.values()) await deleteE2EUser(s.userId).catch(() => {});
  });

  /**
   * 请求密码重置（429 感知）。
   *
   * /request-password-reset 为 better-auth 内置限流 3 次/60s（滑动窗口，服务端
   * memory 存储）——三语各一次恰好占满窗口，连续重跑套件时上一轮的配额仍在
   * 窗口内会 429：按 X-Retry-After 等待后重试一次（窗口必已滑出）。
   * CI 单次运行无此污染，等待分支不会触发。
   */
  async function requestPasswordReset(email: string, redirectTo: string): Promise<Response> {
    let res = await e2eFetch("/api/auth/request-password-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: process.env.E2E_ORIGIN ?? BASE_URL },
      body: JSON.stringify({ email, redirectTo }),
    });
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("x-retry-after") ?? "60");
      await Bun.sleep(Math.min(retryAfter * 1000 + 1_000, 62_000));
      res = await e2eFetch("/api/auth/request-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: process.env.E2E_ORIGIN ?? BASE_URL },
        body: JSON.stringify({ email, redirectTo }),
      });
    }
    return res;
  }

  for (const locale of FLOW3_LOCALES) {
    it(`${locale}: 注册页渲染 + lang 属性正确`, async () => {
      const res = await e2eFetch(`/${locale}/auth/sign-up`, { headers: { Accept: "text/html" } });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(`<html lang="${locale}"`);
    });

    it(`${locale}: 注册成功（响应含用户，未登录态）`, async () => {
      // 与前一次注册保持间隔（/sign-up 3 次/10s 滑动窗口）；
      // 邮箱全小写——better-auth 注册时会归一化为小写（断言与之一致）
      await Bun.sleep(4_500);
      const email = e2eEmail(`reg-${locale}`);
      const password = ["RegFlow3b", "Pass123", "!"].join("");
      const res = await e2eFetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: process.env.E2E_ORIGIN ?? BASE_URL },
        body: JSON.stringify({ email, password, name: `E2E72-${locale}` }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { user: { id: string; email: string } };
      expect(body.user.email).toBe(email);
      state.set(locale, {
        userId: body.user.id,
        email,
        password,
        cookie: "",
        newPassword: `Reset3b-${locale.replace("-", "")}-Pass!`,
        resetToken: "",
      });
    });

    it(`${locale}: 邮箱验证（本地铸造令牌）→ 建会话 + emailVerified=true`, async () => {
      const s = state.get(locale)!;
      const token = await mintEmailVerificationToken(s.email);
      const res = await e2eFetch(
        `/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent(`${BASE_URL}/${locale}/auth/verify-email`)}`,
        { headers: { Accept: "text/html" } },
      );
      // autoSignInAfterVerification：302 到 callbackURL 且 Set-Cookie 建会话
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`${BASE_URL}/${locale}/auth/verify-email`);
      const cookie = res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      expect(cookie).toContain("better-auth.session_token");
      s.cookie = cookie;

      const sessionRes = await e2eFetch("/api/auth/get-session", { headers: { cookie } });
      expect(sessionRes.status).toBe(200);
      const session = (await sessionRes.json()) as {
        user: { email: string; emailVerified: boolean };
      };
      expect(session.user.email).toBe(s.email);
      expect(session.user.emailVerified).toBe(true);
    });

    it(`${locale}: 已验证用户可进入前台（dashboard 200 + 语言正确）`, async () => {
      const s = state.get(locale)!;
      const res = await e2eFetch(`/${locale}/dashboard`, {
        headers: { Accept: "text/html", cookie: s.cookie },
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(`<html lang="${locale}"`);
    });

    // E-01「注册触发验证邮件真实入队/投递」断言迁至 tests/e2e/email-delivery.spec.ts
    // （A-09：outbox 密文解密 + 模板变量 + worker 单次消费 + Mailpit 收件）——
    // 本文件的三语链专注本地铸造令牌路径（无邮件凭据环境的兜底通道）。

    it(`${locale}: 忘记密码页渲染 + lang 属性正确`, async () => {
      const res = await e2eFetch(`/${locale}/auth/forgot-password`, {
        headers: { Accept: "text/html" },
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(`<html lang="${locale}"`);
    });

    it(`${locale}: 请求密码重置 → 模糊响应 + 重置令牌落库可直取（verifications 表）`, async () => {
      const s = state.get(locale)!;
      // 与其他语言的找回请求保持间隔（/request-password-reset 3 次/60s）
      await Bun.sleep(2_000);
      const res = await requestPasswordReset(s.email, `${BASE_URL}/${locale}/auth/reset-password`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status: boolean; message: string };
      expect(body.status).toBe(true);
      expect(body.message).not.toContain(s.email);

      // 重置令牌从 DB 直取（verifications 表，identifier=reset-password:<token>），
      // 存入链路状态供下一用例消费。issue #77 修复后 outbox 降级写入不再抛错，
      // 令牌行跨用例稳定（本地实测 ≥1.25s 无消失）；仍保持请求后紧邻读取，
      // 对清理任务 / 竞态保持敏感。
      const token = await readResetPasswordToken(s.userId);
      expect(token).toBeTruthy();
      s.resetToken = token!;
    }, 90_000); // 429 等待分支最长 ~62s（仅本地连续重跑触发；CI 单轮直通 ~2s）

    it(`${locale}: 消费令牌完成重置密码 → 200；已用令牌重放 → 400 且密码未被篡改`, async () => {
      const s = state.get(locale)!;
      // 有效令牌重置 → 200 {status:true}。issue #77 修复前此端点必 500：
      // resetPassword 先 consumeVerificationValue（令牌一次性删除）再 await
      // onPasswordReset 邮件 outbox 写入，而 outbox 在该端点无事务上下文必抛
      // "Auth email outbox requires an active transaction"（与 EMAIL_CREDENTIALS_KEY
      // 是否配置无关）——outbox 降级策略（lib/auth/email-outbox.ts）上线后转绿
      const res = await e2eFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: process.env.E2E_ORIGIN ?? BASE_URL },
        body: JSON.stringify({ newPassword: s.newPassword, token: s.resetToken }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: true });

      // 已用令牌重放 → 400 INVALID_TOKEN（一次性消费语义明确失败）；
      // 「密码未被篡改」由 zh-CN 双验用例闭环证明（新密码 = 本用例首次设置的值）
      const replay = await e2eFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: process.env.E2E_ORIGIN ?? BASE_URL },
        body: JSON.stringify({ newPassword: `Replay3b-${locale.replace("-", "")}-Pass!`, token: s.resetToken }),
      });
      expect(replay.status).toBe(400);
      expect(await replay.json()).toMatchObject({ code: "INVALID_TOKEN" });
    });

    it(`${locale}: 重置密码页渲染 + lang 属性正确`, async () => {
      const res = await e2eFetch(`/${locale}/auth/reset-password`, {
        headers: { Accept: "text/html" },
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(`<html lang="${locale}"`);
    });
  }

  it("zh-CN: 重置后旧密码失效 / 新密码登录双验（/sign-in 限流窗口内仅主 locale 闭环）", async () => {
    // 旧密码已随重置失效 → 401 INVALID_EMAIL_OR_PASSWORD（better-auth 模糊文案）
    const s = state.get("zh-CN")!;
    const oldAttempt = await signIn(s.email, s.password);
    expect(oldAttempt.status).toBe(401);
    // 新密码（重置时设置的值）可登录 → 200 + 会话 cookie；同时闭环证明
    // 「已用令牌重放」未篡改密码（若被改写此处必 401）
    const newAttempt = await signIn(s.email, s.newPassword);
    expect(newAttempt.status).toBe(200);
    expect(newAttempt.cookie).toContain("better-auth.session_token");
  });

  it("三语链路状态完整登记（防静默跳过）", () => {
    for (const locale of FLOW3_LOCALES) {
      const s = state.get(locale);
      expect(s).toBeDefined();
      expect(s!.userId).toBeTruthy();
      expect(s!.cookie).toContain("better-auth.session_token");
      expect(s!.resetToken).toBeTruthy();
    }
  });
});
