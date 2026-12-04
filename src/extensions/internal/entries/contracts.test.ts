/**
 * 条目域契约单测（P2-02）：路由表、账号 JWT、错误契约与状态映射。
 *
 * `.route()` 来自 `@orpc/openapi/extensions/route` 的 side-effect 扩展。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta, openapi } from "@orpc/openapi";
import { os } from "@orpc/server";

import { z } from "zod";

import { describe, expect, it } from "bun:test";

import { OpenAPIHandler } from "@orpc/openapi/fetch";

import { ENTRY_ERROR_STATUS_MAP, entriesContract } from "./contracts";

/** 文档口径路由表（APP API-19/20/21/22） */
const ROUTE_TABLE = [
  ["listEntries", "GET", "/api/v1/policies/{policyId}/entries", 200],
  ["createEntry", "POST", "/api/v1/policies/{policyId}/entries", 201],
  ["updateEntry", "PATCH", "/api/v1/policies/{policyId}/entries/{entryId}", 200],
  ["deleteEntry", "DELETE", "/api/v1/policies/{policyId}/entries/{entryId}", 200],
] as const;

describe("entriesContract（条目域，四端点）", () => {
  it("路由键恰为四端点", () => {
    expect(Object.keys(entriesContract).toSorted()).toEqual([
      "createEntry",
      "deleteEntry",
      "listEntries",
      "updateEntry",
    ]);
  });

  it("method/path/successStatus 与 APP 一致", () => {
    for (const [name, method, path, successStatus] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(entriesContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.successStatus, name).toBe(successStatus);
    }
  });

  it("每端点 description ≥20 字符、summary 非空（OpenAPI 门禁）", () => {
    for (const [name, contract] of Object.entries(entriesContract)) {
      const meta = getOpenAPIMeta(contract);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
    }
  });

  it("四端点都要求账号 JWT（appJwtAuth）", () => {
    for (const [name, contract] of Object.entries(entriesContract)) {
      const meta = getOpenAPIMeta(contract);
      const fn = meta?.spec as ((current: object) => { security: unknown }) | undefined;
      expect(fn?.({})?.security, name).toEqual([{ appJwtAuth: [] }]);
    }
  });

  it("错误码 → HTTP 状态映射为冻结口径", () => {
    expect(ENTRY_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-29": 403,
      "EC-55": 422,
      "EC-20": 422,
      "EC-21": 409,
      "EC-22": 409,
      "EC-23": 409,
      "EC-50": 404,
      "EC-82": 409,
      "EC-98": 409,
      RATE_LIMITED: 429,
    });
  });

  it("HTTP query 字符串 pageSize 经 coerce 解析，越界仍拒绝", () => {
    const schema = (entriesContract.listEntries["~orpc"].inputSchemas[0] ?? null) as {
      safeParse: (value: unknown) => { success: boolean };
    } | null;
    expect(schema).not.toBeNull();

    expect(schema?.safeParse({ policyId: "pp_01", pageSize: "20" }).success).toBe(true);
    expect(schema?.safeParse({ policyId: "pp_01", pageSize: 20 }).success).toBe(true);
    expect(schema?.safeParse({ policyId: "pp_01", pageSize: "0" }).success).toBe(false);
    expect(schema?.safeParse({ policyId: "pp_01", pageSize: "51" }).success).toBe(false);
    expect(schema?.safeParse({ policyId: "pp_01", pageSize: "abc" }).success).toBe(false);
  });

  it("HTTP ?pageSize=20 经真实 OpenAPIHandler 解析为数字", async () => {
    // oRPC 的 `~orpc.inputSchemas` 运行时即 zod schema：测试内桥接到强类型
    const schema = entriesContract.listEntries["~orpc"].inputSchemas[0] as unknown as z.ZodType<{
      policyId: string;
      pageSize?: number;
    }>;
    const echo = os
      .meta(openapi({ method: "GET", path: "/api/v1/policies/{policyId}/entries", summary: "echo" }))
      .input(schema)
      .handler(async ({ input }) => ({ pageSize: input.pageSize ?? null }));
    const handler = new OpenAPIHandler({ entries: { list: echo } });

    const { response } = await handler.handle(
      new Request("http://localhost/api/v1/policies/pp_01/entries?pageSize=20"),
      { context: {} },
    );
    if (!response) throw new Error("未匹配路由");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ pageSize: 20 });
  });
});
