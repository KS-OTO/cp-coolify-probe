/**
 * 认证服务入口单测：探活、路径白名单、no-store。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({ getAuth: async () => ({ handler: async () => new Response("ok") }) }));

import { AUTH_HEALTH_PATH, createAuthFetch, startAuthServer } from "./auth-standalone";

describe("createAuthFetch", () => {
  it("探活返回 200 no-store", async () => {
    const response = await createAuthFetch()(new Request(`http://auth.local${AUTH_HEALTH_PATH}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("仅 /api/auth/* 进入 handler 并强制 no-store", async () => {
    const handler = mock(async () => new Response("handled", { headers: { "cache-control": "max-age=60" } }));
    const fetchAuth = createAuthFetch(async () => handler);
    const response = await fetchAuth(new Request("http://auth.local/api/auth/session"));
    expect(await response.text()).toBe("handled");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("非认证路径 404，不调用 handler", async () => {
    const handler = mock(async () => new Response("handled"));
    const response = await createAuthFetch(async () => handler)(new Request("http://auth.local/api/v1/users"));
    expect(response.status).toBe(404);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("default handler / startAuthServer", () => {
  it("默认 handler 走 getAuth().handler（不注入）", async () => {
    const response = await createAuthFetch()(new Request("http://auth.local/api/auth/ok"));
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("startAuthServer 绑定 AUTH_PORT/默认端口", () => {
    const original = Bun.serve;
    const serve = mock((options: { port: number; hostname: string }) => ({
      hostname: options.hostname,
      port: options.port,
    }));
    Bun.serve = serve as unknown as typeof Bun.serve;
    try {
      const server = startAuthServer({ port: 4321, hostname: "127.0.0.1" });
      expect(server.port).toBe(4321);
      expect(serve).toHaveBeenCalledWith(expect.objectContaining({ port: 4321, hostname: "127.0.0.1" }));
    } finally {
      Bun.serve = original;
    }
  });
});
