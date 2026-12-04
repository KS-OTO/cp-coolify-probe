/**
 * oRPC 安全插件真 HTTP 回归（对抗审计 F/H 组 P0-4a）
 *
 * 背景：`src/app/api/rpc/security-plugins.test.ts` 里 413 体积上限与跨站顶层
 * 导航 GET 403 的断言长期挂 `it.skipIf(DOM_REGISTERED)`——`test-setup.ts` 无条件
 * 注册 happy-dom，使这两条**安全语义**从未执行（全量 7000+ 测试里仅有的 2 个 skip）。
 *
 * 处置：单测只保留装配契约，行为断言迁到本文件，经真实 HTTP 通道验证插件的
 * 实际效果（RequestLimit 与 GetMethodCsrfProtection 都工作在路由匹配之前，
 * 因此刻意打向不存在的路径也能触发）。
 */
import { describe, it, expect } from "bun:test";

import { BASE_URL, adminSignIn, e2eGate } from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** 公开 GET 端点：CSRF 插件在路由/鉴权前生效 */
const PROBE_PATH = "/api/rpc/oauth/public-providers";

/** 需要登录的 POST 端点：RequestLimit 在鉴权通过后生效 */
const POST_PROBE_PATH = "/api/rpc/users/batch-status";

/** 超过 /api/rpc 2 MiB 上限的请求体（3 MiB） */
const OVERSIZED_BODY = JSON.stringify({ payload: "x".repeat(3 * 1024 * 1024) });

describeE2E("oRPC 安全插件（真 HTTP）", () => {
  it("RequestLimit：超过 2 MiB 的请求体 → 413", async () => {
    const cookie = await adminSignIn();
    const res = await Bun.fetch(`${BASE_URL}${POST_PROBE_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: BASE_URL },
      body: OVERSIZED_BODY,
    });
    expect(res.status).toBe(413);
  });

  it("GetMethodCsrfProtection：跨站顶层导航 GET → 403", async () => {
    const res = await Bun.fetch(`${BASE_URL}${PROBE_PATH}`, {
      method: "GET",
      headers: {
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      },
    });
    expect(res.status).toBe(403);
  });

  it("GetMethodCsrfProtection：同站顶层导航 GET 不被 CSRF 拒绝", async () => {
    const res = await Bun.fetch(`${BASE_URL}${PROBE_PATH}`, {
      method: "GET",
      headers: {
        "sec-fetch-site": "same-origin",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      },
    });
    expect(res.status).not.toBe(403);
  });

  it("普通 GET（无 Sec-Fetch 头）不被 CSRF 拒绝", async () => {
    const res = await Bun.fetch(`${BASE_URL}${PROBE_PATH}`, { method: "GET" });
    expect(res.status).not.toBe(403);
  });
});
