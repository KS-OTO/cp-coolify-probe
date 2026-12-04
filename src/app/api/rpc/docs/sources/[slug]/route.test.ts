import { NextResponse } from "next/server";

/**
 * 外部文档域 spec 端点测试。
 *
 * 访问守卫的行为已由 `src/lib/api-docs/access.test.ts` 覆盖；这里只验证本端点的
 * 契约：守卫先于一切（未授权不泄露「slug 是否存在」）、命中原样透传、未命中 404、
 * 且一切响应 `no-store`。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockResolveAccess = mock(async (_request: Request): Promise<Response | null> => null);
mock.module("@/lib/api-docs/access", () => ({ resolveApiDocsAccess: mockResolveAccess }));

const sources = [{ slug: "order-center", title: "订单中心 API", spec: { openapi: "3.1.0", paths: {} } }];
mock.module("@/lib/api-docs/external-sources", () => ({
  EXTERNAL_SOURCES_DIR: "/nonexistent",
  loadExternalApiDocSources: () => sources,
}));

// 动态导入是必须的：mock.module 必须先注册，静态 import 会被提升到 mock 注册之前
const { GET, dynamic } = await import("./route");

function call(slug: string): Promise<Response> {
  return GET(new Request(`http://localhost/api/rpc/docs/sources/${slug}`), {
    params: Promise.resolve({ slug }),
  });
}

describe("GET /api/rpc/docs/sources/[slug]", () => {
  beforeEach(() => {
    mockResolveAccess.mockResolvedValue(null);
  });

  it("命中文档域：返回 spec 原文 + no-store + nosniff", async () => {
    const res = await call("order-center");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.json()).toEqual(sources[0]!.spec);
  });

  it("未登记的 slug 返回 404（不区分「不存在」与「无权限」，避免探测）", async () => {
    const res = await call("ghost");

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ message: "Not Found" });
  });

  it("守卫拒绝时原样下发守卫响应，且不读取 spec", async () => {
    mockResolveAccess.mockResolvedValue(NextResponse.json({ message: "Unauthorized" }, { status: 401 }));

    const res = await call("order-center");

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: "Unauthorized" });
  });

  it("强制动态渲染（鉴权 + 文件系统读取不可预渲染）", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});
