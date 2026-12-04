/**
 * /api/health 健康检查端点测试
 *
 * mock @/db（沿用 src/server/procedures/system.test.ts 的 mock.module 范式），
 * 验证：
 * - 连通且核心表存在 → 200 + `db:"ok"` / `schema:"ok"`
 * - 连不上 → 503 + `db:"error"`
 * - 连得上但核心表缺失（空库/迁移未应用）→ 503 + `db:"degraded"` / `schema:"missing"`
 *   （对抗审计 F 组 P0：只 `select 1` 会让空库部署通过门禁）
 * - buildTime 注入；no-store 禁缓存（容器 HEALTHCHECK 不得读到缓存结果）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { APP_VERSION } from "@/lib/version";

mock.module("server-only", () => ({}));

const mockExecute = mock(async () => []);
mock.module("@/db", () => ({
  db: { execute: mockExecute },
}));

// mock.module 必须先于 route 模块求值：静态导入会被提升，故此处保留动态导入
const { GET } = await import("./route");

/** 第 2 次探测（to_regclass）返回核心表存在的行（drizzle `execute` 返回数组） */
function schemaPresent() {
  mockExecute.mockImplementationOnce(async () => []);
  mockExecute.mockImplementationOnce(async () => [{ core: "public.users" }]);
}

beforeEach(() => {
  mockExecute.mockReset();
  mockExecute.mockImplementation(async () => []);
  delete process.env.APP_BUILD_TIME;
});

describe("GET /api/health", () => {
  it("连通且核心表存在：200 + ok 载荷", async () => {
    schemaPresent();
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.db).toBe("ok");
    expect(body.schema).toBe("ok");
    // 版本号唯一来源：version.json（经 src/lib/version.ts），非 package.json 硬读
    expect(body.version).toBe(APP_VERSION);
    expect(body.version as string).toMatch(/^\d+\.\d+\.\d+$/);
    expect(body.buildTime).toBeNull();
    expect(mockExecute).toHaveBeenCalledTimes(2);
  });

  it("核心表缺失（空库 / 迁移未应用）：503 + degraded，部署门禁必须失败", async () => {
    mockExecute.mockImplementationOnce(async () => []);
    mockExecute.mockImplementationOnce(async () => [{ core: null }]);
    const res = await GET();
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("error");
    expect(body.db).toBe("degraded");
    expect(body.schema).toBe("missing");
  });

  it("DB 连不上：503 + error 载荷（不抛出，且不再发起 schema 探测）", async () => {
    mockExecute.mockImplementationOnce(async () => {
      throw new Error("boom");
    });
    const res = await GET();
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("error");
    expect(body.db).toBe("error");
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it("schema 探测语句失败（权限/方言差异）不误判降级", async () => {
    mockExecute.mockImplementationOnce(async () => []);
    mockExecute.mockImplementationOnce(async () => {
      throw new Error("permission denied for schema pg_catalog");
    });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.db).toBe("ok");
  });

  it("APP_BUILD_TIME 注入到载荷", async () => {
    process.env.APP_BUILD_TIME = "2026-09-11T00:00:00.000Z";
    schemaPresent();
    const res = await GET();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.buildTime).toBe("2026-09-11T00:00:00.000Z");
  });

  it("no-store 禁缓存", async () => {
    schemaPresent();
    const res = await GET();
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
