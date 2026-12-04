/**
 * App spec 响应契约补强单测（审计 §5 #1/#15）。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { applyAppResponsePolicy, PAYLOAD_TOO_LARGE_CODE } from "./app-response-headers";

type Json = Record<string, unknown>;

/** 构造最小 App spec：一个无请求体操作 + 一个已有 413 的写操作 */
function makeSpec(): OpenAPIDocument<"3.2.0"> {
  return {
    openapi: "3.2.0",
    info: { title: "t", version: "1" },
    paths: {
      "/api/v1/things": {
        get: {
          operationId: "thingsList",
          responses: {
            "200": {
              description: "ok",
              headers: { "x-request-id": { schema: { type: "string" } } },
              content: { "application/json": { schema: { type: "object" } } },
            },
            "429": {
              description: "limited",
              headers: {
                "ratelimit-limit": { schema: { type: "string" } },
                "retry-after": { schema: { type: "string" } },
              },
            },
          },
        },
        post: {
          operationId: "thingsCreate",
          requestBody: { content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "created" } },
        },
        put: {
          operationId: "thingsBundle",
          requestBody: { content: { "application/json": { schema: { type: "object" } } } },
          responses: {
            "200": { description: "ok" },
            "413": {
              description: "诊断包超过大小上限",
              content: { "application/json": { schema: { oneOf: [{ $ref: "#/components/schemas/Ec76" }] } } },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {},
      schemas: {
        Ec76: { title: "Ec76", properties: { code: { const: "EC-76" }, data: {} } },
        Ec67: { title: "Ec67", properties: { code: { const: "EC-67" }, data: {} } },
      },
    },
  } as unknown as OpenAPIDocument<"3.2.0">;
}

/** 取操作对象（测试内部便捷访问） */
function operation(spec: OpenAPIDocument<"3.2.0">, method: string): Json {
  const paths = (spec as unknown as Json).paths as Record<string, Record<string, Json>>;
  return paths["/api/v1/things"]![method]!;
}

describe("applyAppResponsePolicy", () => {
  it("声明 6 个 Header 组件（含 x-trace-id 的 32 位 hex 约束）", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    const headers = (spec as unknown as Json).components as Record<string, Record<string, Json>>;
    expect(Object.keys(headers.headers!).toSorted()).toEqual([
      "RateLimitLimit",
      "RateLimitRemaining",
      "RateLimitReset",
      "RetryAfter",
      "XRequestId",
      "XTraceId",
    ]);
    expect(headers.headers!.XTraceId).toMatchObject({ schema: { pattern: "^[0-9a-f]{32}$" } });
    expect(headers.headers!.RateLimitRemaining).toMatchObject({ schema: { type: "integer", minimum: 0 } });
  });

  it("成功响应常驻 x-request-id / x-trace-id / RateLimit-*（不含 Retry-After）", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    const headers = (operation(spec, "get").responses as Record<string, Json>)["200"]!.headers as Json;
    expect(headers).toEqual({
      "x-request-id": { $ref: "#/components/headers/XRequestId" },
      "x-trace-id": { $ref: "#/components/headers/XTraceId" },
      "ratelimit-limit": { $ref: "#/components/headers/RateLimitLimit" },
      "ratelimit-remaining": { $ref: "#/components/headers/RateLimitRemaining" },
      "ratelimit-reset": { $ref: "#/components/headers/RateLimitReset" },
    });
  });

  it("拒绝响应额外引用 Retry-After", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    const headers = (operation(spec, "get").responses as Record<string, Json>)["429"]!.headers as Json;
    expect(headers["retry-after"]).toEqual({ $ref: "#/components/headers/RetryAfter" });
    expect(headers["x-trace-id"]).toEqual({ $ref: "#/components/headers/XTraceId" });
  });

  it("有请求体的操作补 413 + AppErrorEnvelope schema；只读操作不补", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    const responses = operation(spec, "post").responses as Record<string, Json>;
    expect(responses["413"]!.content).toEqual({
      "application/json": { schema: { $ref: "#/components/schemas/AppErrorEnvelope" } },
    });
    // 413 无频控但必须带链路 ID：orpc:check 断言 8 要求每个响应声明 x-request-id
    expect(responses["413"]!.headers).toEqual({
      "x-request-id": { $ref: "#/components/headers/XRequestId" },
      "x-trace-id": { $ref: "#/components/headers/XTraceId" },
    });
    expect((operation(spec, "get").responses as Record<string, Json>)["413"]).toBeUndefined();
    const schemas = ((spec as unknown as Json).components as Record<string, Record<string, Json>>).schemas!;
    expect(schemas.AppErrorEnvelope).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["code", "messageKey", "message", "data", "traceId", "requestId", "serverTime"],
      properties: { code: { pattern: "^EC-(0[1-9]|[1-9][0-9]|[1-9][0-9]{2})$" } },
    });
  });

  it("错误响应（≥400）schema 全部收敛为 AppErrorEnvelope（D1）", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    const get429 = (operation(spec, "get").responses as Record<string, Json>)["429"] as Json;
    expect(get429.content).toEqual({
      "application/json": { schema: { $ref: "#/components/schemas/AppErrorEnvelope" } },
    });
    const put413 = (operation(spec, "put").responses as Record<string, Json>)["413"] as Json;
    expect(put413.content).toEqual({
      "application/json": { schema: { $ref: "#/components/schemas/AppErrorEnvelope" } },
    });
  });

  it("已有 413（诊断 EC-76）保留原说明并追加统一超限语义，重复施加不叠加", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    applyAppResponsePolicy(spec);
    const description = String((operation(spec, "put").responses as Record<string, Json>)["413"]!.description);
    expect(description.startsWith("诊断包超过大小上限")).toBe(true);
    expect(description.split(PAYLOAD_TOO_LARGE_CODE).length - 1).toBe(1);
    expect(description).toContain("6 MiB");
  });

  it("收敛后删除失去引用的错误组件，保留三件套", () => {
    const spec = makeSpec();
    applyAppResponsePolicy(spec);
    const schemas = ((spec as unknown as Json).components as Record<string, Record<string, Json>>).schemas!;
    expect(Object.keys(schemas).toSorted()).toEqual(["AppErrorEnvelope", "ErrorData", "FieldError"]);
  });

  it("空 paths（测试替身）不抛错", () => {
    const spec = makeSpec();
    ((spec as unknown as Json).paths as Record<string, unknown>) = {};
    expect(() => applyAppResponsePolicy(spec)).not.toThrow();
  });
});
