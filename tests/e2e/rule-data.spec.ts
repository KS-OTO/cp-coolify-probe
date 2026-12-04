/**
 * E2E：规则数据 App API 与 Admin 页面（issue #110 §6.2；2026-09-21 测试完整性加固）。
 *
 * 本地 dev server 全真链路（真实 better-auth 登录 + 真实路由 + 真实 DB）。
 * 路线 A 正向链路（真实 Casdoor JWT 上传/下载）依赖 Casdoor 私钥签发，
 * 归 dev 环境真机验证（#110 待真机清单）；本 spec 覆盖：
 * - 鉴权负路径（fail-closed 401 语义，匿名）
 * - **管理员认证链路**（adminSignIn → 菜单 SSR 文案 / stats / list / 无权限 403 /
 *   文档面 200）——此前全匿名是「菜单不可见仍全绿」的逃逸根因，勿回退
 *
 * 依赖：被测库已应用 rule_files 迁移（缺表 → stats 用例红，即部署前置警报）。
 */
import { describe, expect, it, beforeAll, afterAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import { e2eGate, adminSignIn, e2eFetch, provisionUser, deleteE2EUser } from "./helpers";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

/** 规则数据 API 未认证请求（无 Bearer 头；版本协商先于鉴权，故带契约版本头） */
function anonFetch(path: string, init?: { method?: string }): Promise<Response> {
  return Bun.fetch(`${BASE_URL}${path}`, {
    method: init?.method ?? "GET",
    headers: { "content-type": "application/json", "x-api-version": "2" },
    redirect: "manual",
  });
}

/** 管理员会话（beforeAll 登录一次；429 感知由 helpers.signIn 承担） */
let adminCookie = "";
/** 普通用户（403 fail-closed 断言用；afterAll 级联清理） */
let user: { id: string; email: string; cookie: string };

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
  adminCookie = await adminSignIn();
  user = await provisionUser("ruledata");
  expect(adminCookie).toBeTruthy();
  expect(user.cookie).toBeTruthy();
});

afterAll(async () => {
  if (!E.ready) return;
  if (user?.id) await deleteE2EUser(user.id).catch(() => {});
});

describeE2E("规则数据 App API：未认证 fail-closed（路线 A）", () => {
  it("GET /api/v1/rules 未认证 → 401", async () => {
    const res = await anonFetch("/api/v1/rules");
    expect(res.status).toBe(401);
  });

  it("POST /api/v1/rules 未认证 → 401（不产生任何副作用）", async () => {
    const res = await anonFetch("/api/v1/rules", { method: "POST" });
    expect(res.status).toBe(401);
  });

  it("DELETE /api/v1/rules/{id} 未认证 → 401", async () => {
    const res = await anonFetch("/api/v1/rules/f-1", { method: "DELETE" });
    expect(res.status).toBe(401);
  });

  it("伪造 Bearer token → 401（fail-closed，不泄露内部状态）", async () => {
    const res = await Bun.fetch(`${BASE_URL}/api/v1/rules`, {
      headers: { authorization: "Bearer forged.invalid.token", "x-api-version": "2" },
    });
    expect(res.status).toBe(401);
  });
});

describeE2E("Admin /admin/rule-data 权限落点（US-M1）", () => {
  it("未登录直访 → 精确 307 到同语言登录页（回归锁定，禁止放宽为恒真区间）", async () => {
    const res = await Bun.fetch(`${BASE_URL}/zh-CN/admin/rule-data`, {
      redirect: "manual",
      headers: { accept: "text/html" },
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/zh-CN/auth/sign-in");
  });
});

describeE2E("Admin 认证链路（管理员登录态；2026-09-21 加固）", () => {
  it("管理员访问 /admin/rule-data → 200 且 SSR 输出含「用户数据」组与「用户规则数据」子项", async () => {
    // 菜单文案经 AppSidebar 真实翻译管线渲染进 SSR HTML——
    // 直出中文 name 会被置空（线上验收缺陷），本断言即其 e2e 回归锚点
    const res = await e2eFetch("/zh-CN/admin/rule-data", {
      headers: { accept: "text/html", cookie: adminCookie },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("用户数据");
    expect(html).toContain("用户规则数据");
  });

  it("管理员调用 ruleDataAdmin/stats → 200 且输出统计字段（真实 DB 查询，缺迁移即红）", async () => {
    const res = await e2eFetch("/api/rpc/ruleDataAdmin/stats", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      // oRPC 2.0-beta RPC 协议：POST 体为序列化信封（{ json: input }），
      // 裸对象会反序列化为 undefined（既有实现口径，见 route.test.ts 信封用例）
      body: JSON.stringify({ json: {} }),
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    // 信封无关断言：只锁定统计字段存在（oRPC RPC 信封格式不进契约）
    expect(body).toContain("files");
    expect(body).toContain("users");
    expect(body).toContain("totalBytes");
  });

  it("管理员调用 ruleDataAdmin/list → 200 且输出列表结构", async () => {
    const res = await e2eFetch("/api/rpc/ruleDataAdmin/list", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: adminCookie },
      // RPC 信封（同 stats）：裸 { limit } 会被反序列化为 undefined → 400
      body: JSON.stringify({ json: { limit: 20 } }),
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("items");
    expect(body).toContain("nextCursor");
  });

  it("普通用户调用 stats → 403 FORBIDDEN（internal:* fail-closed）", async () => {
    const res = await e2eFetch("/api/rpc/ruleDataAdmin/stats", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: user.cookie },
      body: JSON.stringify({ json: {} }),
    });
    expect(res.status).toBe(403);
    const body = await res.text();
    expect(body).toContain("FORBIDDEN");
  });
});

describeE2E("App API 文档面（/api/v1/docs，管理员守卫）", () => {
  // 匿名 404 与 /api/rpc/docs 同语义：allow 拒绝 → 未匹配回退，契约存在性不外泄
  it("GET /api/v1/docs 未登录 → 404（守卫拒绝，与 /api/rpc/docs 一致）", async () => {
    const res = await anonFetch("/api/v1/docs");
    expect(res.status).toBe(404);
  });

  it("GET /api/v1/docs/spec.json 未登录 → 404（契约内容不出管理边界，issue #9）", async () => {
    const res = await anonFetch("/api/v1/docs/spec.json");
    expect(res.status).toBe(404);
  });

  it("管理员会话 → spec.json 200，OpenAPI 3.2 且含五端点路径", async () => {
    const res = await e2eFetch("/api/v1/docs/spec.json", { headers: { cookie: adminCookie } });
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { openapi?: string; paths?: Record<string, unknown> };
    expect(spec.openapi).toMatch(/^3\.2/);
    const paths = Object.keys(spec.paths ?? {});
    expect(paths).toContain("/api/v1/rules");
    expect(paths).toContain("/api/v1/rules/{id}");
    expect(paths).toContain("/api/v1/rules/{id}/download");
  });

  it("普通用户会话 → spec.json 200（本面只要求登录态）", async () => {
    const res = await e2eFetch("/api/v1/docs/spec.json", { headers: { cookie: user.cookie } });
    expect(res.status).toBe(200);
  });
});
