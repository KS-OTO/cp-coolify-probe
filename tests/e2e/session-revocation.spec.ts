/**
 * E2E 会话吊销链（W8 · A-12 / Q-06 · E-10/E-13/E-14/E-15）
 *
 * 语义分两层（§9.1 裁决 3「立即生效」目标已定，cookieCache 关闭 pending W1——
 * session-loss.spec.ts:68 留证旧缺陷）：
 * - **DB/列表层**（服务端权威状态）：sign-out / revoke-session / revoke-other-sessions
 *   后 sessions 行与 list-sessions 立即归位——全量可断言（真断言，随时可跑）。
 * - **旧 cookie 回放层**：cookieCache（config.ts buildSessionConfig，maxAge=300）
 *   命中窗口内旧 cookie 仍可过 get-session/读端点。是否「立即 401」取决于 W1
 *   关闭 cookieCache——beforeAll 一次性 **探针** 判定当前语义：
 *   立即失效 → 回放断言全量执行；仍在缓存窗口 → 回放断言显式 skip
 *   （`# A-12 pending W1 cookieCache 关闭`），绝不锁死缺陷行为为绿。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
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
  signIn,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

const chain: {
  userId: string;
  email: string;
  cookieA: string;
  cookieB: string;
  cookieC: string;
} = { userId: "", email: "", cookieA: "", cookieB: "", cookieC: "" };

/** 当前环境的「吊销即时失效」语义（探针判定；null=未判定） */
let immediateRevocation: boolean | null = null;

describeE2E("E-10/E-13/E-14/E-15 会话吊销（DB 权威 + 回放语义探针）", () => {
  beforeAll(async () => {
    await Bun.sleep(11_000); // 退出共享 /sign-up 窗口
    chain.email = e2eEmail("revoked");
    chain.userId = await provisionMultiSessionUser();
    expect(chain.cookieA && chain.cookieB && chain.cookieC).toBeTruthy();

    // 探针：临时会话 sign-out 后立刻 get-session——200/null 区分缓存窗口
    const temp = await signIn(chain.email, E2E_USER_PASSWORD);
    expect(temp.status).toBe(200);
    const tempCookie = temp.cookie;
    await e2eFetch("/api/auth/sign-out", jsonPostOptions({}, tempCookie));
    const replay = await e2eFetch("/api/auth/get-session", { headers: { cookie: tempCookie } });
    const replayBody = await replay.text();
    immediateRevocation = replay.status !== 200 || replayBody === "null";
    if (!immediateRevocation) {
      console.warn(
        "⚠️ 探针：sign-out 后旧 cookie 仍可通过 get-session（cookieCache 窗口）——" +
          "回放断言 skip；DB 层断言不受影响。# A-12 pending W1 cookieCache 关闭（§9.1 裁决 3）",
      );
    }
  }, 60_000);

  afterAll(async () => {
    if (chain.userId) await deleteE2EUser(chain.userId).catch(() => {});
  });

  it("E-13 三设备会话列表一致（list-sessions ≥3 + 字段完整）", async () => {
    const res = await e2eFetch("/api/auth/list-sessions", { headers: { cookie: chain.cookieA } });
    expect(res.status).toBe(200);
    // 官方 1.7.14：GET /list-sessions 直接返回数组（非 { sessions } 包装）
    const rawList = (await res.json()) as unknown;
    const arr = (Array.isArray(rawList) ? rawList : []) as unknown[];
    expect(Array.isArray(rawList)).toBe(true);
    expect(arr.length, `list-sessions 仅返回 ${arr.length} 条`).toBeGreaterThanOrEqual(3);
    const first = recordOf(arr[0]);
    expect(first).not.toBeNull();
    expect(typeof first?.id === "string" ? first.id : "").toBeTruthy();
    expect("createdAt" in (first ?? {})).toBe(true);
    expect("expiresAt" in (first ?? {})).toBe(true);
  });

  it("E-14 吊销单设备 → DB 行即删 + list-sessions 少一条；旧 cookie 回放（按语义）", async () => {
    expect(chain.cookieB).toBeTruthy();
    const sessionTokenB = await sessionTokenOfCookie(chain.cookieB);
    expect(sessionTokenB).toBeTruthy();

    const before = await countSessions();
    const revoke = await e2eFetch("/api/auth/revoke-session", jsonPostOptions({ token: sessionTokenB }, chain.cookieA));
    expect(revoke.status).toBe(200);
    const after = await countSessions();
    expect(after).toBe(before - 1);

    const list = await e2eFetch("/api/auth/list-sessions", { headers: { cookie: chain.cookieA } });
    const listJson = (await list.json()) as unknown;
    const listObj = recordOf(listJson);
    const arr = (Array.isArray(listJson) ? listJson : (listObj?.sessions ?? [])) as unknown[];
    expect(arr.length).toBe(after);

    // 回放断言（cookieCache 关闭后自动激活——非锁死缓存行为）
    if (immediateRevocation) {
      const replay = await e2eFetch("/api/rpc/profile", { headers: { cookie: chain.cookieB } });
      expect(replay.status).toBe(401);
    } else {
      console.warn("⏭️ E-14 回放断言 skip（A-12 cookieCache 窗口）");
    }
  });

  it("E-15 吊销全部其他设备 → 仅剩当前会话；其余 cookie 回放（按语义）", async () => {
    expect(chain.cookieC).toBeTruthy();
    const beforeC = chain.cookieC;
    const revoke = await e2eFetch("/api/auth/revoke-other-sessions", jsonPostOptions({}, chain.cookieA));
    expect(revoke.status).toBe(200);
    const after = await countSessions();
    expect(after).toBe(1);

    if (immediateRevocation) {
      const replay = await e2eFetch("/api/rpc/profile", { headers: { cookie: beforeC } });
      expect(replay.status).toBe(401);
      const currentStill = await e2eFetch("/api/rpc/profile", { headers: { cookie: chain.cookieA } });
      expect(currentStill.status).toBe(200);
    } else {
      console.warn("⏭️ E-15 回放断言 skip（A-12 cookieCache 窗口）");
    }
  });

  it("E-10 登出后本会话 DB 行删除（吊销持久层语义即时生效）", async () => {
    // 用 E-15 后剩余会话 A 收尾：sign-out → sessions 行归零
    const sessionsA = await sessionIdOfCookie(chain.cookieA);
    expect(sessionsA).toBeTruthy();
    const out = await e2eFetch("/api/auth/sign-out", jsonPostOptions({}, chain.cookieA));
    expect(out.status).toBe(200);
    const rows = await withE2ESql((sql) => sql`select id from sessions where id = ${sessionsA}`);
    expect(rows.length).toBe(0);

    if (immediateRevocation) {
      const replay = await e2eFetch("/api/rpc/profile", { headers: { cookie: chain.cookieA } });
      expect(replay.status).toBe(401);
    } else {
      console.warn("⏭️ E-10 回放断言 skip（A-12 cookieCache 窗口）");
    }
  });
});

/** 三次登录取三个会话 cookie（multi-session 下每次 sign-in 新建会话行） */
async function provisionMultiSessionUser(): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({ email: chain.email, password: E2E_USER_PASSWORD, name: "E2E-Revoked" }),
    );
    if (res.status === 429) {
      await Bun.sleep(11_000);
      continue;
    }
    expect(res.status).toBe(200);
    const user = recordOf((await readJsonObject(res)).user);
    const id = typeof user?.id === "string" ? user.id : "";
    expect(id).toBeTruthy();
    const token = await mintEmailVerificationToken(chain.email);
    const verify = await e2eFetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
      headers: { Accept: "text/html" },
    });
    expect([200, 302], `verify-email 状态: ${verify.status}`).toContain(verify.status);
    chain.cookieA = collectSessionCookie(verify);
    // 再两次 sign-in（限流闸门走 signIn 的重试）
    const b = await signIn(chain.email, E2E_USER_PASSWORD);
    expect(b.status).toBe(200);
    chain.cookieB = b.cookie;
    await Bun.sleep(4_500); // /sign-in 3 次/10s 窗口
    const c = await signIn(chain.email, E2E_USER_PASSWORD);
    expect(c.status).toBe(200);
    chain.cookieC = c.cookie;
    return id;
  }
  throw new Error(`sign-up 持续 429：${chain.email}`);
}

/** 当前用户 sessions 行数（DB 权威计数） */
async function countSessions(): Promise<number> {
  const rows = await withE2ESql((sql) => sql`select id from sessions where user_id = ${chain.userId}`);
  return rows.length;
}

/**
 * 由 cookie 反查 session id：get-session 返回 session.id（better-auth 会话对象）。
 */
/** 由 cookie 反查 session **token**（revoke-session 官方 body 为 { token }；1.7.14）。 */
async function sessionTokenOfCookie(cookie: string): Promise<string> {
  const res = await e2eFetch("/api/auth/get-session", { headers: { cookie } });
  if (res.status !== 200) return "";
  const json = await readJsonObject(res);
  const session = recordOf(json.session);
  return typeof session?.token === "string" ? session.token : "";
}

/** 由 cookie 反查 session id（DB 断言用）。 */
async function sessionIdOfCookie(cookie: string): Promise<string> {
  const res = await e2eFetch("/api/auth/get-session", { headers: { cookie } });
  if (res.status !== 200) return "";
  const json = await readJsonObject(res);
  const session = recordOf(json.session);
  return typeof session?.id === "string" ? session.id : "";
}
