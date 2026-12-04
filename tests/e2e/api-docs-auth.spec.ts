/**
 * E2E Flow 3: API 文档认证守卫（issue #9）
 *
 * 验证 /api-docs 与 /openapi.json 的访问边界：
 * - 匿名浏览器访问文档 → 307 跳登录页；匿名访问契约 → 401
 * - 管理员登录后会话可访问文档与契约
 *
 * 前置：服务已启动且完成 seed（管理员凭据经环境注入，与 seed 同源）。
 */
import { describe, it, expect, beforeAll } from "bun:test";

import { e2eGate } from "./helpers";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "Admin12345!";

async function adminCookie(): Promise<string> {
  const res = await Bun.fetch(`${BASE_URL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

beforeAll(async () => {
  if (!E.ready) return;
  const res = await Bun.fetch(`${BASE_URL}/api/health`);
  if (res.status !== 200) throw new Error(`Server not healthy: ${res.status}`);
});

describeE2E("E2E Flow 3: API 文档认证守卫", () => {
  it("3a. 匿名浏览器访问 /api-docs → 307 跳登录页", async () => {
    const res = await Bun.fetch(`${BASE_URL}/api-docs`, {
      redirect: "manual",
      headers: { Accept: "text/html" },
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/zh-CN/auth/sign-in");
  });

  it("3b. 匿名访问 /openapi.json → 401（静态旁路已封堵）", async () => {
    const res = await Bun.fetch(`${BASE_URL}/openapi.json`);
    expect(res.status).toBe(401);
  });

  it("3c. 管理员会话访问文档与契约 → 200", async () => {
    const cookie = await adminCookie();
    const docs = await Bun.fetch(`${BASE_URL}/api-docs`, {
      headers: { cookie },
    });
    expect(docs.status).toBe(200);
    expect(await docs.text()).toContain("api-reference");

    const spec = await Bun.fetch(`${BASE_URL}/openapi.json`, {
      headers: { cookie },
    });
    expect(spec.status).toBe(200);
    const body = (await spec.json()) as { openapi?: string };
    expect(body.openapi).toMatch(/^3\.2/); // #116 起 oRPC 生成器输出 OpenAPI 3.2
  });
});
