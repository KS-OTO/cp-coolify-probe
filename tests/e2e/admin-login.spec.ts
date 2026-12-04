/**
 * E2E Flow 1: Admin 账户登录进入管理后台
 *
 * 测试管理员通过 Email+Password 登录后访问 Admin 后台。
 * 前置条件：数据库中存在 role="admin" 的用户（通过 seed 脚本创建）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { e2eGate, readJsonObject, recordOf } from "./helpers";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

/** 使用 Bun.fetch 确保 cookie 正确传递（Happy DOM fetch 不传递 cookie） */
async function bunFetch(path: string, options?: RequestInit) {
  return Bun.fetch(`${BASE_URL}${path}`, {
    redirect: "manual",
    ...options,
  });
}

describeE2E("E2E Flow 1: Admin 账户登录", () => {
  let cookieHeader: string | null = null;

  beforeAll(async () => {
    const health = await bunFetch("/api/auth/ok");
    if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
    console.log("✅ Server healthy: /api/auth/ok → 200");
  });

  afterAll(async () => {
    if (cookieHeader) {
      try {
        await bunFetch("/api/auth/sign-out", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: cookieHeader },
        });
      } catch {
        /* cleanup */
      }
    }
  });

  it("1a. 登录页渲染正常", async () => {
    const res = await bunFetch("/zh-CN/auth/sign-in");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Open Template Base");
    console.log("✅ 登录页渲染正常");
  });

  it("1b. Email+Password 登录 → 验证会话", async () => {
    const res = await Bun.fetch(`${BASE_URL}/api/auth/sign-in/email`, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });

    expect([200, 302, 303]).toContain(res.status);

    // 收集 set-cookie headers
    const cookies: string[] = [];
    res.headers.forEach((value, key) => {
      if (key.toLowerCase() === "set-cookie") cookies.push(value);
    });
    if (cookies.length > 0) {
      cookieHeader = cookies.map((c) => c.split(";")[0]).join("; ");
    }
    expect(cookieHeader).toBeTruthy();

    // better-auth 登录响应体直接包含 token + user（W8·§4.5 修复：旧版
    // `expect(body.user.role || body.token)` 是「或」弱断言——role 缺失时
    // 靠 token 兜底，角色语义未被锁定；现 role 与 token 分别硬断言）
    const body = await readJsonObject(res);
    const user = recordOf(body.user);
    expect(user).not.toBeNull();
    expect(user?.email).toBe(ADMIN_EMAIL);
    expect(user?.role).toBe("admin");
    expect(typeof body.token === "string" && body.token.length > 0).toBe(true);
  });

  it("1c. 使用 cookie 调用 get-session 确认会话", async () => {
    // 条件分支删除（§4.5）：会话形状不符即红，不再「log 出键名也算通过」
    const cookie = cookieHeader ?? "";
    expect(cookie).toBeTruthy();
    // Bun.fetch 正确传递 cookie
    const res = await Bun.fetch(`${BASE_URL}/api/auth/get-session`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const data = await readJsonObject(res);
    // get-session 应返回非 null 会话
    expect(data).not.toBeNull();
    const sessionUser = recordOf(data.user);
    expect(sessionUser).not.toBeNull();
    expect(sessionUser?.email).toBe(ADMIN_EMAIL);
    expect(sessionUser?.role).toBe("admin");
  });

  it("1d. Admin 用户可访问 /admin（使用 Bun.fetch 携带 cookie）", async () => {
    const cookie = cookieHeader ?? "";
    expect(cookie).toBeTruthy();
    const res = await Bun.fetch(`${BASE_URL}/zh-CN/admin`, {
      headers: { cookie },
      redirect: "manual",
    });
    // 200 表示管理员成功访问后台
    expect(res.ok).toBe(true);
    console.log(`✅ Admin 后台访问: status=${res.status}`);
  });
});
