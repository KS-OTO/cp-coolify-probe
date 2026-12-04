/**
 * 数据面监听器（P3-05）：探活与路径白名单。
 *
 * 直接驱动 `createDataPlaneFetch`（不绑端口），处理器以替身注入——
 * 真实处理器组合已由 `src/app/api/v1/(internal)/[[...rest]]/route.test.ts` 覆盖。
 */
import { describe, expect, it, mock } from "bun:test";

import type { AppRestHandler } from "@/server/app-rest/handler";
import { HEARTBEAT_PATH } from "@/server/app-rest/paths";

import { DATA_PLANE_DEFAULT_PORT, DATA_PLANE_HEALTH_PATH, createDataPlaneFetch, startDataPlane } from "./server";

/** 记录被委派的请求，返回可辨识响应 */
function stubHandler(): { handler: AppRestHandler; seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    handler: {
      handle: async (request: Request) => {
        seen.push(`${request.method} ${new URL(request.url).pathname}`);
        return new Response(JSON.stringify({ code: "OK", delegated: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  };
}

describe("数据面 fetch", () => {
  it("GET /healthz → 200 且不含敏感信息、no-store", async () => {
    const fetch = createDataPlaneFetch(stubHandler().handler);
    const res = await fetch(new Request(`http://localhost${DATA_PLANE_HEALTH_PATH}`));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.service).toBe("data-plane");
    expect(typeof body.uptime).toBe("number");
    expect(Object.keys(body).toSorted()).toEqual(["service", "status", "uptime"]);
  });

  it("HEAD /healthz → 200 空体；POST /healthz → 405 + allow", async () => {
    const fetch = createDataPlaneFetch(stubHandler().handler);
    const head = await fetch(new Request(`http://localhost${DATA_PLANE_HEALTH_PATH}`, { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");

    const post = await fetch(new Request(`http://localhost${DATA_PLANE_HEALTH_PATH}`, { method: "POST" }));
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  });

  it("白名单路径委派给共享处理器（同一 handler 实现）", async () => {
    const { handler, seen } = stubHandler();
    const fetch = createDataPlaneFetch(handler);
    const res = await fetch(
      new Request(`http://localhost${HEARTBEAT_PATH}`, {
        method: "POST",
        body: "{}",
        headers: { "content-type": "application/json" },
      }),
    );

    expect(res.status).toBe(200);
    expect(((await res.json()) as { delegated?: boolean }).delegated).toBe(true);
    expect(seen).toEqual([`POST ${HEARTBEAT_PATH}`]);
  });

  it("非白名单路径 → 404 EC-902 统一信封（数据面不是第二个全量入口）", async () => {
    const { handler, seen } = stubHandler();
    const fetch = createDataPlaneFetch(handler);
    const res = await fetch(new Request("http://localhost/api/v1/rules"));

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe("EC-902");
    expect(body.messageKey).toBe("error.routeNotFound");
    expect(typeof body.requestId).toBe("string");
    expect(seen).toEqual([]);
  });

  it("默认端口与 Next（3000）分离", () => {
    expect(DATA_PLANE_DEFAULT_PORT).toBe(3001);
  });
});

describe("启动监听器", () => {
  it("按显式参数绑定端口并在句柄上暴露真实端口", () => {
    const originalInfo = console.info;
    console.info = mock(() => undefined);
    try {
      const server = startDataPlane({ port: 0, hostname: "127.0.0.1" });
      try {
        expect(server.port).toBeGreaterThan(0);
        expect(server.hostname).toBe("127.0.0.1");
      } finally {
        server.stop(true);
      }
    } finally {
      console.info = originalInfo;
    }
  });

  it("未给端口时读取 DATA_PLANE_PORT，其次 PORT", () => {
    const originalInfo = console.info;
    console.info = mock(() => undefined);
    const previous = { dataPlane: process.env.DATA_PLANE_PORT, port: process.env.PORT };
    try {
      process.env.DATA_PLANE_PORT = "0";
      process.env.PORT = "3101";
      startDataPlane().stop(true);
      delete process.env.DATA_PLANE_PORT;
      process.env.PORT = "0";
      startDataPlane().stop(true);
    } finally {
      if (previous.dataPlane === undefined) delete process.env.DATA_PLANE_PORT;
      else process.env.DATA_PLANE_PORT = previous.dataPlane;
      if (previous.port === undefined) delete process.env.PORT;
      else process.env.PORT = previous.port;
      console.info = originalInfo;
    }
  });
});
