/**
 * E2E 封禁管理端点回归锁（W8 · A-50 / Q-13 · E-62）
 *
 * role-login-guard `/admin/*` 已收敛为**白名单**（W1 落地，A-17）：
 * - 档① 只读放行（HTTP 可达）：get-user / list-users / list-user-sessions / has-permission
 * - 档② 服务端内部通道（impersonate-user / revoke-user-session / stop-impersonating）：
 *   HTTP 一律 403（ctx.request 缺失才放行——auth.api.* 直调通道）
 * - 档③ 其余全部 403 ENDPOINT_DISABLED —— 含 set-user-password
 *   （A-18：管理员重置改走 W7 事务路径；E-62 原清单「set-user-password 例外 200」
 *   随白名单收敛作废，本文件按白名单现状锁定）
 *
 * 价值：有人误删守卫即 HTTP 级变红（此前仅单测守护，04-qa A-50）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  collectSessionCookie,
  e2eGate,
  e2eFetch,
  jsonPostOptions,
  readJsonObject,
  recordOf,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** 档②+档③ 必 403 的写/接管端点（HTTP 通道） */
const MUST_403_PATHS = ["/admin/create-user", "/admin/set-user-password"] as const;

/**
 * 档②：自校验端点（Phase 3 放行）——不得返回 ENDPOINT_DISABLED；
 * 无 impersonation 会话时应为业务 4xx（400/401），而非策略封禁。
 */
const SELF_GUARDED_PATHS = ["/admin/stop-impersonating"] as const;

/** 档① 只读放行端点（须 200） */
const MUST_200_PATHS = [
  "/admin/list-users",
  "/admin/get-user",
  "/admin/list-user-sessions",
  "/admin/has-permission",
] as const;

let adminCookie = "";
let adminUserId = "";

describeE2E("E-62 管理端点 HTTP 回归锁", () => {
  beforeAll(async () => {
    const res = await e2eFetch(
      "/api/auth/sign-in/email",
      jsonPostOptions({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    );
    expect(res.status, `管理员登录失败: ${res.status}`).toBe(200);
    adminCookie = collectSessionCookie(res);
    expect(adminCookie).toContain("better-auth.session_token");
    const body = await readJsonObject(res);
    const user = recordOf(body.user);
    adminUserId = typeof user?.id === "string" ? user.id : "";
    expect(adminUserId).toBeTruthy();
  });

  afterAll(async () => {
    if (adminCookie) await e2eFetch("/api/auth/sign-out", jsonPostOptions({}, adminCookie)).catch(() => {});
  });

  for (const path of MUST_403_PATHS) {
    it(`封禁锁：POST ${path} → 403 ENDPOINT_DISABLED（admin 会话）`, async () => {
      const res = await e2eFetch(`/api/auth${path}`, jsonPostOptions({}, adminCookie));
      expect(res.status, `${path} 状态 ${res.status}`).toBe(403);
      const body = await readJsonObject(res);
      expect(body.code).toBe("ENDPOINT_DISABLED");
    });
  }

  for (const path of SELF_GUARDED_PATHS) {
    it(`自校验放行：POST ${path} 不受 ENDPOINT_DISABLED 拦截`, async () => {
      const res = await e2eFetch(`/api/auth${path}`, jsonPostOptions({}, adminCookie));
      const body = await readJsonObject(res);
      expect(body.code).not.toBe("ENDPOINT_DISABLED");
      expect([400, 401]).toContain(res.status);
    });
  }

  it("只读档①：list-users → 200（白名单放行，防守卫过度拦截）", async () => {
    // 官方 1.7.14：只读端点为 GET + query（POST 会 404，与白名单无关）
    const res = await e2eFetch("/api/auth/admin/list-users?limit=5&offset=0", {
      headers: { cookie: adminCookie },
    });
    expect(res.status).toBe(200);
    const body = await readJsonObject(res);
    expect(Array.isArray(body.users)).toBe(true);
  });

  it("只读档①：get-user / list-user-sessions / has-permission → 非 403", async () => {
    const gu = await e2eFetch(`/api/auth/admin/get-user?id=${encodeURIComponent(adminUserId)}`, {
      headers: { cookie: adminCookie },
    });
    expect(gu.status).toBe(200);
    // list-user-sessions 为 POST + body（官方 1.7.14）
    const ls = await e2eFetch(
      "/api/auth/admin/list-user-sessions",
      jsonPostOptions({ userId: adminUserId }, adminCookie),
    );
    expect(ls.status).toBe(200);
    // has-permission 为 POST + { userId, permissions }（官方 defaultStatements 形状）
    const hp = await e2eFetch(
      "/api/auth/admin/has-permission",
      jsonPostOptions({ userId: adminUserId, permissions: { user: ["list"] } }, adminCookie),
    );
    // has-permission：admin 通配 → 200 {success:true}；参数形状不符 400 亦可（关键是≠403）
    expect([200, 400], `has-permission ${hp.status}`).toContain(hp.status);
    expect(hp.status).not.toBe(403);
  });

  it("MUST_200 清单完整性登记（档①四处均已覆盖断言）", () => {
    // 白名单扩张（W1）时本清单须同步补断言——数量变化即红（防漏测漂移）
    expect(MUST_200_PATHS.length).toBe(4);
    // Phase 3：stop-impersonating 移入自校验放行档 → 封禁清单 10 + 自校验 1
    expect(MUST_403_PATHS.length).toBe(2);
    expect(SELF_GUARDED_PATHS.length).toBe(1);
  });
});
