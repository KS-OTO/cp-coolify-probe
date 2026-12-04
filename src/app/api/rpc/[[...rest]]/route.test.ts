import { openapi } from "@orpc/openapi";
import { ORPCError, os } from "@orpc/server";

import { z } from "zod";

/**
 * 用户故事：作为 API 客户端，我需要 oRPC 路由端点正常工作，
 * 以便调用 /api/rpc/** 下的 procedure。
 *
 * 验收标准：
 * - 未匹配的路径返回 404（双通道均未命中）
 * - RPC 通道：procedure 树路径（/api/rpc/system/health）命中
 * - OpenAPI 通道：契约 REST 路径（/api/rpc/users 等）命中
 * - 裸路径（无 /api/rpc 前缀）不命中
 */
import { describe, it, expect, mock } from "bun:test";

// 用真实 procedure 构造 mini router，验证双通道匹配链路
const healthProcedure = os.meta(openapi({ method: "GET", path: "/system/health" })).handler(async () => ({
  status: "ok",
}));

const usersListProcedure = os.meta(openapi({ method: "GET", path: "/users" })).handler(async () => ({
  items: [],
  total: 0,
}));

/** 必然抛错的 procedure：驱动 onError 拦截器（rpc 与 openapi 通道各一） */
const boomProcedure = os.meta(openapi({ method: "GET", path: "/system/boom" })).handler(async () => {
  throw new Error("boom");
});

/** 带 input 的 procedure：锁定 RPC 协议信封（裸体 → 400，信封 → 200） */
const rateLimitedProcedure = os.handler(async () => {
  throw new ORPCError("RATE_LIMITED", { message: "请求过于频繁" });
});

const echoProcedure = os
  .input(z.object({ limit: z.number().int().optional() }))
  .handler(async ({ input }) => ({ echo: input.limit ?? null }));

/**
 * 受保护写 procedure（P1-10 授权前置回归）：
 * 声明权限点后，未携带凭证的畸形请求必须在 schema 校验之前得到 401。
 */
const protectedEchoProcedure = os
  .meta(openapi({ method: "POST", path: "/protected/echo", description: "权限：users.edit。" }))
  .input(z.object({ limit: z.number().int() }))
  .handler(async ({ input }) => ({ echo: input.limit }));

mock.module("@/server/router", () => ({
  router: {
    system: {
      health: healthProcedure,
      boom: boomProcedure,
      rate: rateLimitedProcedure,
      echo: echoProcedure,
    },
    protected: {
      echo: protectedEchoProcedure,
    },
    users: {
      list: usersListProcedure,
    },
  },
}));

// route.ts 顶层 import guards（A-24 resolveCaller）→ 隔离其运行时依赖：
// server-only / better-auth 实例（本套件不驱动文档守卫，返回 null 即可）/
// DAL 实时状态查询
mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mock(async () => null) } },
}));
mock.module("@/data/users", () => ({
  getUserAuthStatus: mock(async () => ({ banned: false, role: null, roleEnabled: true })),
}));

const { GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS } = await import("./route");

describe("oRPC API 路由（双通道，prefix=/api/rpc）", () => {
  describe("GET", () => {
    it("未匹配路径返回 404", async () => {
      const request = new Request("http://localhost/api/rpc/nonexistent", { method: "GET" });
      const response = await GET(request as never);

      expect(response.status).toBe(404);
    });

    it("RPC 通道：procedure 树路径命中 → 200", async () => {
      // oRPC v2：RPC 通道默认仅接受 POST/PUT/PATCH/DELETE（GET 需显式开启）
      const request = new Request("http://localhost/api/rpc/system/health", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const response = await POST(request as never);

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.json).toMatchObject({ status: "ok" });
    });

    it("OpenAPI 通道：契约 REST 路径命中 → 200", async () => {
      const request = new Request("http://localhost/api/rpc/users", { method: "GET" });
      const response = await GET(request as never);

      expect(response.status).toBe(200);
      // OpenAPI 通道直接返回 JSON（非 RPC 的 { json: ... } 包装）
      const body = await response.json();
      expect(body).toMatchObject({ items: [], total: 0 });
    });

    it("裸路径（无 /api/rpc 前缀）不命中 → 404", async () => {
      const request = new Request("http://localhost/users", { method: "GET" });
      const response = await GET(request as never);

      expect(response.status).toBe(404);
    });
  });

  describe("POST", () => {
    it("未匹配路径返回 404", async () => {
      const request = new Request("http://localhost/api/rpc/nonexistent", { method: "POST" });
      const response = await POST(request as never);

      expect(response.status).toBe(404);
    });

    it("RPC 通道业务码 RATE_LIMITED → 429（与 OpenAPI 通道同源）", async () => {
      const response = await POST(
        new Request("http://localhost/api/rpc/system/rate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ json: {} }),
        }) as never,
      );
      expect(response.status).toBe(429);
    });

    it("RPC 协议信封：POST 体必须为 { json: input }——裸对象反序列化为 undefined → 400（ruleDataAdmin/list 400 逃逸回归锁定）", async () => {
      // 裸对象：RPC 反序列化取 data.json → undefined → 输入校验 400
      const raw = new Request("http://localhost/api/rpc/system/echo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limit: 5 }),
      });
      const rawRes = await POST(raw as never);
      expect(rawRes.status).toBe(400);
      expect(await rawRes.text()).toContain("Malformed request");

      // 信封体：反序列化命中 input → 200 回显
      const enveloped = new Request("http://localhost/api/rpc/system/echo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: { limit: 5 } }),
      });
      const envelopedRes = await POST(enveloped as never);
      expect(envelopedRes.status).toBe(200);
      expect(await envelopedRes.json()).toEqual({ json: { echo: 5 } });
    });

    it("P1-10：受保护 procedure 无凭证时校验前 401（畸形体不泄露字段错误）", async () => {
      const response = await POST(
        new Request("http://localhost/api/rpc/protected/echo", {
          method: "POST",
          headers: { "content-type": "application/json" },
          // limit 应为 number：若先校验会得到 400 + 字段明细
          body: JSON.stringify({ json: { limit: "not-a-number" } }),
        }) as never,
      );

      expect(response.status).toBe(401);
    });

    it("P1-10：受保护 procedure 带 Bearer 时进入校验 → 400 字段错误", async () => {
      const response = await POST(
        new Request("http://localhost/api/rpc/protected/echo", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer e2e-unsigned-token" },
          body: JSON.stringify({ json: { limit: "not-a-number" } }),
        }) as never,
      );

      expect(response.status).toBe(400);
    });
  });
});

describe("HEAD 与请求体上限", () => {
  it("HEAD 复用 GET 状态与响应头，且无响应体", async () => {
    const response = await HEAD(new Request("http://localhost/api/rpc/system/health", { method: "HEAD" }) as never);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });

  it("OPTIONS 返回 204 且 Allow 含 HEAD（D13）", () => {
    const response = OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("allow")).toContain("HEAD");
    expect(response.headers.get("allow")).toContain("OPTIONS");
  });

  it("RPC/OpenAPI 均挂载 RequestLimit 2MB 与 v1 6MB（B3 装配断言）", async () => {
    const { createSecurityPlugins, MAX_BODY_SIZE, APP_REST_MAX_BODY_SIZE } = await import("@/server/security-plugins");
    expect(MAX_BODY_SIZE).toBe(2 * 1024 * 1024);
    expect(APP_REST_MAX_BODY_SIZE).toBe(6 * 1024 * 1024);
    expect(createSecurityPlugins().some((plugin) => plugin.name === "~request-limit")).toBe(true);
  });
});

describe("PUT / PATCH / DELETE 入口", () => {
  it.each(["PUT", "PATCH", "DELETE"] as const)("%s 走 dispatch 并命中 RPC 通道", async (method) => {
    const request = new Request("http://localhost/api/rpc/system/health", {
      method,
      headers: { "content-type": "application/json" },
      body: method === "DELETE" ? undefined : JSON.stringify({}),
    });
    const response = await { GET, POST, PUT, PATCH, DELETE }[method](request as never);

    expect(response.status).toBe(200);
    expect((await response.json()).json).toMatchObject({ status: "ok" });
  });
});

describe("异常拦截（onError）", () => {
  it("procedure 抛错时经 onError 记录并回 500（RPC 与 OpenAPI 通道）", async () => {
    const rpcRequest = new Request("http://localhost/api/rpc/system/boom", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const rpcResponse = await POST(rpcRequest as never);
    expect(rpcResponse.status).toBe(500);

    const openapiRequest = new Request("http://localhost/api/rpc/system/boom", { method: "GET" });
    const openapiResponse = await GET(openapiRequest as never);
    expect(openapiResponse.status).toBe(500);
  });
});
