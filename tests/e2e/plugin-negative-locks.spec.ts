/**
 * E2E 未引入插件负向锁（W8 · A-51 / Q-14 · E-64）
 *
 * 本锁只覆盖**仍未引入**的插件（anonymous / siwe / one-tap 等）。
 * passkey / username / phone / email-otp / SSO / oauth-provider 已正式引入，
 * 不得再列入负向锁。
 * 未注册路由 → 4xx（非 5xx），避免半成品 500 暴露。
 *
 * @remarks 若 W2 后续**有意**引入对应页面，必须同步引入服务端插件并更新本锁
 * （红即提醒：能力边界变更需要显式登记，防「UI 先于服务端」半成品）。
 */
import { describe, it, expect, beforeAll } from "bun:test";

import { e2eGate, e2eFetch } from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** 端点矩阵：未注册路由 → 404；带 zod 的入口 → 400；均禁 5xx。显式类型避免 as const 窄联合丢 body 字段 */
interface LockedEndpoint {
  readonly path: string;
  readonly method: "GET" | "POST";
  readonly body?: Record<string, unknown>;
}

const LOCKED_ENDPOINTS: readonly LockedEndpoint[] = [
  { path: "/api/auth/sign-in/anonymous", method: "POST", body: {} },
  { path: "/api/auth/siwe/nonce", method: "GET" },
  { path: "/api/auth/one-tap/callback", method: "POST", body: {} },
];

/** 页面矩阵：未引入入口一律 404（Next not-found），禁 200 半成品 */
const LOCKED_PAGES = ["/zh-CN/auth/anonymous", "/zh-CN/auth/siwe"] as const;

describeE2E("E-64 未引入插件负向锁", () => {
  beforeAll(async () => {
    const health = await e2eFetch("/api/auth/ok");
    if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
  });

  for (const { path, method, body } of LOCKED_ENDPOINTS) {
    it(`${method} ${path} → 4xx 非 5xx（未注册能力不得以内部错误暴露）`, async () => {
      const res = await e2eFetch(path, {
        method,
        headers: {
          "Content-Type": "application/json",
          origin: new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000").origin,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      // 404/400/405/403 均可（路由缺失或 zod 校验先手）；5xx = 半途装配红灯
      expect(res.status, `${path} → ${res.status}`).toBeLessThan(500);
      expect([400, 401, 403, 404, 405], `${path} 状态 ${res.status}`).toContain(res.status);
      // 响应体不得泄露堆栈/内部错误
      const text = await res.text();
      expect(text).not.toMatch(/Traceback|TypeError:|SyntaxError:|at .*\.mjs:\d+/);
    });
  }

  for (const page of LOCKED_PAGES) {
    it(`页面 ${page} → 404（无半成品 UI）`, async () => {
      const res = await e2eFetch(page, { headers: { Accept: "text/html" } });
      expect(res.status, `${page} 应 404，实际 ${res.status}`).toBe(404);
    });
  }

  it("矩阵规模锁定（能力引入时须同步更新本锁清单——漏改即红）", () => {
    expect(LOCKED_ENDPOINTS.length).toBe(3);
    expect(LOCKED_PAGES.length).toBe(2);
  });
});
