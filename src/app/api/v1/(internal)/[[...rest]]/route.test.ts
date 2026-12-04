/**
 * App REST API 挂载点测试（issue #110；2026-09-21 重写为真 handler 集成测试）。
 *
 * 此前用 FakeOpenAPIHandler 整体 mock——挂载行为、插件 allow 守卫、spec 生成
 * 全部未被执行（mock-echo 断言），且单文件覆盖率门禁红。现沿用
 * src/app/api/rpc/[[...rest]]/route.test.ts 同款模式：
 * 真 OpenAPIHandler + mini router（mock @/extensions/app-rest-router 注入），
 * 验证真实匹配/守卫/spec 服务链路。
 */
import { openapi } from "@orpc/openapi";
import { os, ORPCError } from "@orpc/server";

import { z } from "zod";

import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { APP_REST_ALLOWED_METHODS } from "@/server/app-rest/paths";

// mini router：真契约元数据 + 可注入上下文的 echo（验证 buildContext 真实行为）
const echoContext = os
  .$context<{ ip: string; requestId: string; authType: string }>()
  .meta(openapi({ method: "GET", path: "/api/v1/rules", summary: "echo context" }))
  .handler(async ({ context }) => ({
    ip: context.ip,
    requestId: context.requestId,
    authType: context.authType,
  }));

/** 必然抛 QUOTA_EXCEEDED：驱动 RULE_DATA 错误状态映射（422）与 onError 拦截器 */
const quotaBoom = os
  .meta(openapi({ method: "PUT", path: "/api/v1/rules/{id}", summary: "boom quota" }))
  .input(z.object({ id: z.string().min(1) }))
  .handler(async () => {
    throw new ORPCError("QUOTA_EXCEEDED", { message: "文件数已达配额上限" });
  });

mock.module("@/extensions/app-rest-router", () => ({
  internalAppRouter: {
    ruleData: { list: echoContext, overwrite: quotaBoom },
  },
  RULE_DATA_ERROR_STATUS_MAP: {
    FORBIDDEN_BANNED: 403,
    VALIDATION_ERROR: 422,
    QUOTA_EXCEEDED: 422,
    STORAGE_UNAVAILABLE: 503,
  },
  DEVICE_ERROR_STATUS_MAP: {
    "EC-04": 401,
    "EC-29": 403,
    "EC-30": 404,
    "EC-86": 409,
    "EC-98": 409,
    RATE_LIMITED: 429,
  },
  // handler 组合会读取全部域映射：mock 必须列全，否则具名导入报 SyntaxError
  ENTRY_ERROR_STATUS_MAP: {},
  DIAGNOSTICS_ERROR_STATUS_MAP: {},
  NETWORK_ERROR_STATUS_MAP: {},
  POLICY_ERROR_STATUS_MAP: {},
  STATS_ERROR_STATUS_MAP: {},
  FEEDBACK_ERROR_STATUS_MAP: {},
  NOTIFICATION_ERROR_STATUS_MAP: {},
}));

/** 文档守卫依赖：getSession 按用例注入（admin / 普通用户 / null / 抛错） */
const mockGetSession = mock(async (_opts?: unknown): Promise<unknown> => null);
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: (opts: unknown) => mockGetSession(opts) } },
}));

// A-24：allowDocs 经 guards.resolveCaller 做 DB 实时复核（banned/role/roleEnabled），
// 测试以 getUserAuthStatus mock 驱动裁决结果；guards 顶层 import "server-only"
mock.module("server-only", () => ({}));
const mockGetUserAuthStatus = mock(async (): Promise<unknown> => ({ banned: false, role: "admin", roleEnabled: true }));
mock.module("@/data/users", () => ({ getUserAuthStatus: mockGetUserAuthStatus }));

const { GET, POST, PUT, PATCH, DELETE, OPTIONS, dynamic, allowDocs } = await import("./route");

describe("api/v1 (internal) 挂载点（真 handler）", () => {
  const savedTrusted = process.env.TRUSTED_PROXIES;
  beforeEach(() => {
    delete process.env.TRUSTED_PROXIES;
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "admin", roleEnabled: true });
  });
  afterEach(() => {
    if (savedTrusted === undefined) delete process.env.TRUSTED_PROXIES;
    else process.env.TRUSTED_PROXIES = savedTrusted;
  });

  it("GET /api/v1/rules 契约命中：透传响应并注入真实上下文（ip 唯一解析器 / requestId UUID / authType none）", async () => {
    const res = await GET(
      new Request("http://localhost/api/v1/rules", {
        headers: { "x-forwarded-for": "203.0.113.9", "x-api-version": "2" },
      }) as never,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ip: string; requestId: string; authType: string };
    expect(body.ip).toBe("203.0.113.9");
    expect(body.authType).toBe("none");
    expect(body.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it("A-25：多段链未配受信网段 → unknown（伪造左值不再决定归属）；配置后从右向左剥离", async () => {
    const res = await GET(
      new Request("http://localhost/api/v1/rules", {
        headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.9, 70.41.3.18", "x-api-version": "2" },
      }) as never,
    );
    expect(((await res.json()) as { ip: string }).ip).toBe("unknown");

    process.env.TRUSTED_PROXIES = "70.41.3.18";
    const stripped = await GET(
      new Request("http://localhost/api/v1/rules", {
        headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.9, 70.41.3.18", "x-api-version": "2" },
      }) as never,
    );
    // 70.41.3.18 受信剥离 → 203.0.113.9（最右不可信跳）；伪造的 1.2.3.4 被忽略
    expect(((await stripped.json()) as { ip: string }).ip).toBe("203.0.113.9");
  });

  it("PUT /api/v1/rules/{id} 抛 QUOTA_EXCEEDED → 422 + EC-22 信封（遗留码已收敛）", async () => {
    const res = await PUT(
      new Request("http://localhost/api/v1/rules/f-1", {
        method: "PUT",
        headers: { "x-api-version": "2" },
      }) as never,
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; messageKey: string };
    expect(body.code).toBe("EC-22");
    expect(body.messageKey).toBe("error.ruleQuotaExceeded");
  });

  it("未匹配路径 → 404 统一信封（EC-902，取代裸 error 对象）", async () => {
    const res = await POST(
      new Request("http://localhost/api/v1/unknown", {
        method: "POST",
        headers: { "x-api-version": "2" },
      }) as never,
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe("EC-902");
    expect(body.messageKey).toBe("error.routeNotFound");
    expect(body.data).toBeNull();
    expect(typeof body.requestId).toBe("string");
  });

  it("全方法导出 + force-dynamic（鉴权/限流/审计不可预渲染）", () => {
    expect(typeof GET).toBe("function");
    expect(typeof POST).toBe("function");
    expect(typeof PUT).toBe("function");
    expect(typeof PATCH).toBe("function");
    expect(typeof OPTIONS).toBe("function");
    expect(typeof DELETE).toBe("function");
    expect(dynamic).toBe("force-dynamic");
  });

  it("约束⑦：DATA_PLANE_TAKEOVER=heartbeat 时心跳路径本侧 404 EC-902（已迁出数据面）", async () => {
    process.env.DATA_PLANE_TAKEOVER = "heartbeat";
    try {
      const res = await POST(
        new Request("http://localhost/api/v1/devices/self/heartbeat", {
          method: "POST",
          headers: { "x-api-version": "2" },
        }) as never,
      );
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as { code: string }).code).toBe("EC-902");
    } finally {
      delete process.env.DATA_PLANE_TAKEOVER;
    }
  });

  it("迁出路径 404 回写 X-Request-Id / X-Trace-Id（网关关联 ID 原样复用）", async () => {
    const requestId = "0190f0aa-1234-7abc-8def-0123456789ab";
    const traceId = "0123456789abcdef0123456789abcdef";
    process.env.DATA_PLANE_TAKEOVER = "heartbeat";
    try {
      const res = await PUT(
        new Request("http://localhost/api/v1/devices/self/heartbeat", {
          method: "PUT",
          headers: { "x-request-id": requestId, "x-trace-id": traceId },
        }) as never,
      );
      expect(res.status).toBe(404);
      expect(res.headers.get("x-request-id")).toBe(requestId);
      expect(res.headers.get("x-trace-id")).toBe(traceId);
      const body = (await res.json()) as { requestId: string };
      expect(body.requestId).toMatch(/^req_/);
    } finally {
      delete process.env.DATA_PLANE_TAKEOVER;
    }
  });

  it("OPTIONS → 204 方法发现（allow 列全量方法，no-store 不可缓存）", () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("allow")).toBe(APP_REST_ALLOWED_METHODS);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("PATCH 走同一 handle：路径存在但方法未声明 → 404 EC-902（不隐式放行）", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/v1/rules/f-1", {
        method: "PATCH",
        headers: { "x-api-version": "2" },
      }) as never,
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("EC-902");
  });

  it("DELETE 未匹配 → 404 EC-902（导出面对齐全方法）", async () => {
    const res = await DELETE(
      new Request("http://localhost/api/v1/ghost", {
        method: "DELETE",
        headers: { "x-api-version": "2" },
      }) as never,
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("鉴权失败：POST 文档路径匿名会话 → 404（守卫先于方法处理，不回 405/200）", async () => {
    mockGetSession.mockResolvedValue(null);
    const res = await POST(new Request("http://localhost/api/v1/docs/spec.json", { method: "POST" }) as never);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("EC-902");
  });

  describe("X-API-Version 契约闸门（C-05）", () => {
    it("缺失 → 400 EC-54（field=X-API-Version reason=missing），不进入路由", async () => {
      const res = await GET(new Request("http://localhost/api/v1/rules") as never);
      expect(res.status).toBe(400);
      const body = (await res.json()) as {
        code: string;
        data: { fields?: Array<{ field: string; reason: string }> };
      };
      expect(body.code).toBe("EC-54");
      expect(body.data.fields?.[0]).toEqual({ field: "X-API-Version", reason: "missing" });
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("版本不匹配 → 400 EC-54 + reason=unsupported_version", async () => {
      const res = await GET(
        new Request("http://localhost/api/v1/rules", { headers: { "x-api-version": "1" } }) as never,
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { code: string; data: { reason?: string } };
      expect(body.code).toBe("EC-54");
      expect(body.data.reason).toBe("unsupported_version");
    });

    it("文档路径豁免：/api/v1/docs 无版本头仍走文档守卫（200/404，不给 400）", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } });
      const res = await GET(new Request("http://localhost/api/v1/docs/spec.json") as never);
      expect(res.status).toBe(200);
    });

    it("未知路径 + 合规版本头 → 仍为 404 EC-902（闸门不掩盖路由判定）", async () => {
      const res = await GET(
        new Request("http://localhost/api/v1/nope", { headers: { "x-api-version": "2" } }) as never,
      );
      expect(res.status).toBe(404);
      expect(((await res.json()) as { code: string }).code).toBe("EC-902");
    });
  });
});

describe("文档守卫（issue #9：契约不出管理边界；allow 经 allowDocs → getSession mock 驱动）", () => {
  it("管理员会话 → spec.json 200（OpenAPI 3.2 + mini 契约路径）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } });
    const res = await GET(new Request("http://localhost/api/v1/docs/spec.json") as never);
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { openapi?: string; paths?: Record<string, unknown> };
    expect(spec.openapi).toMatch(/^3\.2/);
    expect(Object.keys(spec.paths ?? [])).toContain("/api/v1/rules");
  });

  it("管理员会话 → 文档 UI 200 HTML", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } });
    const res = await GET(new Request("http://localhost/api/v1/docs", { headers: { accept: "text/html" } }) as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("html");
  });

  it("匿名（getSession null）→ 404（allow 拒绝即未匹配回退，契约存在性不外泄）", async () => {
    mockGetSession.mockResolvedValue(null);
    const res = await GET(new Request("http://localhost/api/v1/docs/spec.json") as never);
    expect(res.status).toBe(404);
  });

  it("普通用户会话 → 200（本面只要求登录态；实时 role 非 admin 不再拦截）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "normal-user" } });
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "normal-user", roleEnabled: true });
    const res = await GET(new Request("http://localhost/api/v1/docs/spec.json") as never);
    expect(res.status).toBe(200);
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "admin", roleEnabled: true });
  });

  it("getSession 抛错 → 降级拒绝 404（fail-closed，不 5xx）", async () => {
    mockGetSession.mockRejectedValue(new Error("db down"));
    const res = await GET(new Request("http://localhost/api/v1/docs/spec.json") as never);
    expect(res.status).toBe(404);
  });

  it("allowDocs 单元：实时裁决各态（admin/普通/banned/降权/删除/异常）", async () => {
    const liveAdmin = { banned: false, role: "admin", roleEnabled: true };
    mockGetSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } });
    mockGetUserAuthStatus.mockResolvedValue(liveAdmin);
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(true);

    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "normal-user", roleEnabled: true });
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(true);

    mockGetUserAuthStatus.mockResolvedValue({ banned: true, role: "admin", roleEnabled: true });
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(false);

    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "admin", roleEnabled: false });
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(false);

    mockGetUserAuthStatus.mockResolvedValue(null); // 用户已删除 → 吊销立即生效
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(false);

    mockGetSession.mockResolvedValue(null);
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(false);

    mockGetSession.mockRejectedValue(new Error("db down"));
    expect(await allowDocs({ context: { headers: new Headers() } })).toBe(false);

    // 还原默认（防用例间状态泄漏）
    mockGetSession.mockResolvedValue({ user: { id: "u-admin", role: "admin" } });
    mockGetUserAuthStatus.mockResolvedValue(liveAdmin);
  });
});
