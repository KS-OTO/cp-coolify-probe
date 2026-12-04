/**
 * E2E issue #72 · 场景「locale 前缀与 auth 交叉」（P1 认证全流程）
 *
 * 用户故事：作为多语言用户，语言偏好在认证流转（登录 / 已登录访问认证页 /
 * 匿名访问受保护页）前后必须保持稳定——无前缀路径要收敛到我的语言，
 * 已带前缀的路径绝不在登录跳转中偷换语言（无语言跳变红线）。
 *
 * 现状语义（2026-09-16 在 main 构建上核实）：
 * - 无前缀 /auth/sign-in → 307 按语言级联协商（INTLAYER_LOCALE cookie 优先，
 *   其次 Accept-Language，最后默认 zh-CN）收敛到 /{locale}/auth/sign-in
 * - 已登录访问 /{locale}/auth/sign-in → 307 /{locale}/dashboard（同语言回工作台）
 * - 匿名 /zh-HK/dashboard → 307 /{同 locale}/auth/sign-in（前缀保留）
 *
 * @remarks
 * intlayerProxy 的 locale 重定向统一为 307（非 302）——按现状语义锁定。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import { e2eGate, deleteE2EUser, e2eFetch, provisionUser } from "./helpers";

/** 已登录用户（语言跳变断言使用；afterAll 清理） */
let user: { id: string; email: string; cookie: string };

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
  user = await provisionUser("locale");
  expect(user.cookie).toBeTruthy();
});

afterAll(async () => {
  if (!E.ready) return;
  if (user?.id) await deleteE2EUser(user.id).catch(() => {});
});

describeE2E("E2E #72 locale 与 auth 交叉", () => {
  it("无前缀 /auth/sign-in 按 Accept-Language 收敛（en → /en/auth/sign-in）", async () => {
    const res = await e2eFetch("/auth/sign-in", {
      headers: { Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/en/auth/sign-in");
  });

  it("INTLAYER_LOCALE cookie 优先于 Accept-Language（cookie 断言：zh-HK 偏好被尊重）", async () => {
    const res = await e2eFetch("/auth/sign-in", {
      headers: {
        Accept: "text/html",
        "Accept-Language": "en-US,en;q=0.9",
        cookie: "INTLAYER_LOCALE=zh-HK",
      },
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/zh-HK/auth/sign-in");
  });

  it("无 cookie 无语言头 → 收敛默认语言 zh-CN", async () => {
    const res = await e2eFetch("/auth/sign-in", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/zh-CN/auth/sign-in");
  });

  it("匿名 /zh-HK/dashboard → 登录页带 zh-HK 前缀（登录跳转不换语言）", async () => {
    const res = await e2eFetch("/zh-HK/dashboard", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/zh-HK/auth/sign-in");
  });

  it("已登录访问 /en/auth/sign-in → 同语言回 /en/dashboard（登录前后 locale 不跳变）", async () => {
    const res = await e2eFetch("/en/auth/sign-in", {
      headers: { Accept: "text/html", cookie: user.cookie },
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/en/dashboard");
  });

  it("已登录带 zh-CN 语言 cookie 访问受保护页 → 200 无跨语言重定向", async () => {
    const res = await e2eFetch("/zh-CN/dashboard", {
      headers: { Accept: "text/html", cookie: user.cookie, INTLAYER_LOCALE: "zh-CN" },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="zh-CN"');
  });
});
