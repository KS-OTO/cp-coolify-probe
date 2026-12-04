/**
 * E2E issue #72 · 场景「被封禁（banned）即时生效·程序化」（P0 鉴权与受保护边界）
 *
 * 用户故事：作为运营人员，封禁一个正在使用中的账号后，该账号的**下一次**
 * API/Action 请求必须立刻被拒（红线 10 即时生效），解封后恢复；浏览器级的
 * 「下一次导航被踢出」由 Playwright 分层覆盖，本用例锁定数据/服务层语义。
 *
 * 现状语义（2026-09-16 在 main 构建上核实）：
 * - oRPC 通道：requireAuthMiddleware 以 DB 实时 profile 判定 banned →
 *   401 UNAUTHORIZED「账号不可用」（规避 cookieCache 5 分钟快照窗口）
 * - better-auth 登录通道：封禁用户重新登录 → 403 BANNED_USER（session.create 钩子）
 * - 解封（banned=false）后原通道恢复 200
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import { e2eGate, BASE_URL, E2E_USER_PASSWORD, deleteE2EUser, e2eFetch, provisionUser, setUserBanned } from "./helpers";

/** 被封禁的目标用户（beforeAll 制备，afterAll 清理） */
let user: { id: string; email: string; cookie: string };

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
  user = await provisionUser("banned");
  expect(user.cookie).toBeTruthy();
});

afterAll(async () => {
  if (!E.ready) return;
  if (user?.id) {
    await setUserBanned(user.id, false).catch(() => {});
    await deleteE2EUser(user.id).catch(() => {});
  }
});

describeE2E("E2E #72 封禁即时生效（程序化）", () => {
  it("0a. 前置：封禁前用户 API 调用正常（对照基线）", async () => {
    const res = await e2eFetch("/api/rpc/profile", {
      headers: { cookie: user.cookie },
    });
    expect(res.status).toBe(200);
  });

  it("DB 直改 banned=true 后，下一次 API 请求即被拒（401 账号不可用）", async () => {
    await setUserBanned(user.id, true);
    const res = await e2eFetch("/api/rpc/profile", {
      headers: { cookie: user.cookie },
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code?: string; message?: string };
    expect(body.code).toBe("UNAUTHORIZED");
    expect(body.message).toBe("账号不可用");
  });

  it("封禁后凭密码重新登录 → 403（better-auth BANNED_USER）", async () => {
    const res = await e2eFetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: process.env.E2E_ORIGIN ?? BASE_URL },
      body: JSON.stringify({ email: user.email, password: E2E_USER_PASSWORD }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("BANNED_USER");
  });

  it("解封后同一会话的 API 调用恢复（200）", async () => {
    await setUserBanned(user.id, false);
    const res = await e2eFetch("/api/rpc/profile", {
      headers: { cookie: user.cookie },
    });
    expect(res.status).toBe(200);
    const profile = (await res.json()) as { id: string };
    expect(profile.id).toBe(user.id);
  });
});
