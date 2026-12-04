/**
 * App REST 处理器组装测试（P3-05：Next 挂载点与数据面共用同一实现）。
 *
 * 真 `OpenAPIHandler` + mini router（mock `@/extensions/app-rest-router` 注入），
 * 覆盖：版本闸门、上下文注入、未匹配 404、文档豁免、并发 requestId 隔离。
 */
import { openapi } from "@orpc/openapi";
import { ORPCError, os } from "@orpc/server";

import { z } from "zod";

import { describe, expect, it, mock, beforeEach } from "bun:test";

const echoContext = os
  .$context<{ ip: string; requestId: string }>()
  .meta(openapi({ method: "GET", path: "/api/v1/rules", summary: "echo context" }))
  .handler(async ({ context }) => ({
    ip: context.ip,
    requestId: context.requestId,
  }));

/** 必然抛 RATE_LIMITED：驱动 429 收口（Retry-After / data.retryAfter / no-store） */
const rateLimited = os
  .meta(openapi({ method: "GET", path: "/api/v1/rate-limited", summary: "rate limited" }))
  .handler(async () => {
    throw new ORPCError("RATE_LIMITED", { message: "触发限流" });
  });

/** 受保护端点（openapi description 声明权限点）：驱动 P1-10 授权前置 */
const protectedEcho = os
  .meta(openapi({ method: "POST", path: "/api/v1/protected-echo", description: "权限：users.edit。" }))
  .input(z.object({ n: z.number() }))
  .handler(async ({ input }) => ({ n: input.n }));

mock.module("@/extensions/app-rest-router", () => ({
  internalAppRouter: { ruleData: { list: echoContext, rateLimited, protectedEcho } },
  RULE_DATA_ERROR_STATUS_MAP: {},
  DEVICE_ERROR_STATUS_MAP: {},
  ENTRY_ERROR_STATUS_MAP: {},
  NETWORK_ERROR_STATUS_MAP: {},
  POLICY_ERROR_STATUS_MAP: {},
  DIAGNOSTICS_ERROR_STATUS_MAP: {},
  FEEDBACK_ERROR_STATUS_MAP: {},
  NOTIFICATION_ERROR_STATUS_MAP: {},
  STATS_ERROR_STATUS_MAP: {},
}));

// allowDocs → resolveCaller → getUserAuthStatus；guards 顶层 import "server-only"
mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({ user: { id: "u-admin", role: "admin" }, session: {} }),
    },
  },
}));
mock.module("@/data/users", () => ({
  getUserAuthStatus: async () => ({ banned: false, role: "admin", roleEnabled: true }),
}));

const { createAppRestHandler } = await import("./handler");

const handler = createAppRestHandler();

describe("createAppRestHandler", () => {
  beforeEach(() => {
    delete process.env.TRUSTED_PROXIES;
  });

  it("缺 X-API-Version → 400 EC-54，并注入 request-id/trace-id 与 no-store", async () => {
    const res = await handler.handle(new Request("http://localhost/api/v1/rules"));

    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toBeString();
    expect(res.headers.get("x-trace-id")).toBeString();
    expect(((await res.json()) as { code: string }).code).toBe("EC-54");
  });

  it("契约命中 → 200，且响应头 request-id 与注入上下文一致", async () => {
    const res = await handler.handle(
      new Request("http://localhost/api/v1/rules", {
        headers: { "x-api-version": "2", "x-request-id": "11111111-1111-4111-8111-111111111111" },
      }),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ip: string; requestId: string };
    expect(body.requestId).toBe("11111111-1111-4111-8111-111111111111");
    expect(res.headers.get("x-request-id")).toBe("11111111-1111-4111-8111-111111111111");
    expect(body.ip).toBe("unknown");
  });

  it("未匹配路由 → 404 EC-902 统一信封（不回落到 500）", async () => {
    const res = await handler.handle(
      new Request("http://localhost/api/v1/nope", { headers: { "x-api-version": "2" } }),
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as { code: string }).code).toBe("EC-902");
  });

  it("429 经 HTTP 收口：Retry-After 与 data.retryAfter 一致（缺失回落 1）且 no-store", async () => {
    const res = await handler.handle(
      new Request("http://localhost/api/v1/rate-limited", { headers: { "x-api-version": "2" } }),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("retry-after")).toBe("1");
    const body = (await res.json()) as { code: string; data: { retryAfter?: number } };
    expect(body.code).toBe("EC-05");
    expect(body.data.retryAfter).toBe(1);
  });

  it("体积预拒 413 也带 no-store（错误响应不被缓存）", async () => {
    // 绝对边界而非读常量：改常量即红（Wave 3 变异反证要求）
    const sixMiB = 6 * 1024 * 1024;
    const request = new Request("http://localhost/api/v1/rules", {
      method: "POST",
      headers: { "x-api-version": "2" },
    });
    // 声明长度 > 上限：只读头，不读体
    Object.defineProperty(request, "headers", {
      value: new Headers({ "x-api-version": "2", "content-length": String(sixMiB + 1) }),
    });

    const res = await handler.handle(request);
    expect(res.status).toBe(413);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as { code: string }).code).toBe("EC-905");
  });

  it("上限内的声明长度不被预拒（6 MiB 边界不误伤正常请求）", async () => {
    const sixMiB = 6 * 1024 * 1024;
    const request = new Request("http://localhost/api/v1/rules", {
      method: "POST",
      headers: { "x-api-version": "2" },
    });
    Object.defineProperty(request, "headers", {
      value: new Headers({ "x-api-version": "2", "content-length": String(sixMiB) }),
    });

    const res = await handler.handle(request);
    expect(res.status).not.toBe(413);
  });

  it("P1-10：受保护端点无凭证 → 401 EC-04，畸形体不泄露字段错误", async () => {
    const res = await handler.handle(
      new Request("http://localhost/api/v1/protected-echo", {
        method: "POST",
        headers: { "x-api-version": "2", "content-type": "application/json" },
        body: JSON.stringify({ n: "not-a-number" }),
      }),
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as { code: string }).code).toBe("EC-04");
  });

  it("文档路径豁免版本闸门（spec.json 可直取，管理员守卫放行）", async () => {
    const res = await handler.handle(new Request("http://localhost/api/v1/docs/spec.json"));

    expect(res.status).toBe(200);
    expect(((await res.json()) as { openapi?: string }).openapi).toBeString();
  });

  it("并发请求 requestId 互不串台（runWithRequestId 隔离）", async () => {
    const [first, second] = await Promise.all([
      handler.handle(
        new Request("http://localhost/api/v1/rules", {
          headers: { "x-api-version": "2", "x-request-id": "22222222-2222-4222-8222-222222222222" },
        }),
      ),
      handler.handle(
        new Request("http://localhost/api/v1/rules", {
          headers: { "x-api-version": "2", "x-request-id": "33333333-3333-4333-8333-333333333333" },
        }),
      ),
    ]);

    expect(res2id(await first.json())).toBe("22222222-2222-4222-8222-222222222222");
    expect(res2id(await second.json())).toBe("33333333-3333-4333-8333-333333333333");
  });
});

/** 取响应体中的 requestId */
function res2id(body: unknown): unknown {
  return (body as { requestId?: unknown }).requestId;
}
