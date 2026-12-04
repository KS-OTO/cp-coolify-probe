/**
 * App 请求头参数化单测（审计 §5 #3）。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  API_VERSION_PARAM,
  APP_OPERATION_HEADER_PARAMS,
  applyAppRequestHeaders,
  CLIENT_TIMESTAMP_HEADER,
  IDEMPOTENCY_KEY_HEADER,
} from "./app-request-headers";

type Json = Record<string, unknown>;

/** 构造最小 spec：写操作 / 心跳 / 已声明版本头的操作 */
function makeSpec(): OpenAPIDocument<"3.2.0"> {
  return {
    openapi: "3.2.0",
    info: { title: "t", version: "1" },
    paths: {
      "/api/v1/devices/{deviceId}": {
        parameters: [{ name: "deviceId", in: "path", required: true }],
        delete: { operationId: "devices.deviceAction", responses: { "200": { description: "ok" } } },
      },
      "/api/v1/devices/self/heartbeat": {
        post: {
          operationId: "devices.heartbeat",
          parameters: [API_VERSION_PARAM],
          responses: { "200": { description: "ok" } },
        },
      },
    },
  } as unknown as OpenAPIDocument<"3.2.0">;
}

/**
 * 取操作对象。
 *
 * @param spec - spec 替身
 * @param path - 路径键
 * @param method - 方法名
 * @returns 操作对象
 */
function op(spec: OpenAPIDocument<"3.2.0">, path: string, method: string): Json {
  return ((spec as unknown as Json).paths as Record<string, Record<string, Json>>)[path]![method]!;
}

/**
 * 取某个头参数声明。
 *
 * @param operation - 操作对象
 * @param name - 头名
 * @returns 参数声明（不存在时 `undefined`）
 */
function headerParam(operation: Json, name: string): Json | undefined {
  const params = (operation.parameters ?? []) as Json[];
  return params.find((param) => param.name === name && param.in === "header");
}

describe("applyAppRequestHeaders", () => {
  it("所有操作补 X-API-Version（必填、枚举 2）", () => {
    const spec = makeSpec();
    applyAppRequestHeaders(spec);
    const param = headerParam(op(spec, "/api/v1/devices/{deviceId}", "delete"), "X-API-Version");
    expect(param).toMatchObject({ in: "header", required: true, schema: { type: "string", enum: ["2"] } });
    expect(headerParam(op(spec, "/api/v1/devices/self/heartbeat", "post"), "X-API-Version")).toMatchObject({
      required: true,
    });
  });

  it("写操作声明必填 Idempotency-Key，心跳声明可选 X-Client-Timestamp", () => {
    const spec = makeSpec();
    applyAppRequestHeaders(spec);
    expect(headerParam(op(spec, "/api/v1/devices/{deviceId}", "delete"), IDEMPOTENCY_KEY_HEADER)).toMatchObject({
      required: true,
      schema: { type: "string", format: "uuid" },
    });
    expect(headerParam(op(spec, "/api/v1/devices/self/heartbeat", "post"), CLIENT_TIMESTAMP_HEADER)).toMatchObject({
      required: false,
      schema: { type: "string", format: "date-time" },
    });
  });

  it("保留已有参数且重复施加不重复声明（幂等）", () => {
    const spec = makeSpec();
    applyAppRequestHeaders(spec);
    applyAppRequestHeaders(spec);
    const operation = op(spec, "/api/v1/devices/self/heartbeat", "post");
    const params = operation.parameters as Json[];
    expect(params.filter((param) => param.name === "X-API-Version")).toHaveLength(1);
    expect(params.filter((param) => param.name === CLIENT_TIMESTAMP_HEADER)).toHaveLength(1);
    const pathParams = ((spec as unknown as Json).paths as Record<string, Record<string, Json>>)[
      "/api/v1/devices/{deviceId}"
    ]!.parameters as Json[];
    const deviceParam = pathParams.find((param) => param.name === "deviceId");
    expect(deviceParam).toMatchObject({ in: "path", required: true });
  });

  it("请求头登记表只包含实现里真正读取的头部", () => {
    for (const params of Object.values(APP_OPERATION_HEADER_PARAMS)) {
      for (const param of params) {
        expect([IDEMPOTENCY_KEY_HEADER, CLIENT_TIMESTAMP_HEADER, "If-None-Match"]).toContain(param.name);
        expect(param.in).toBe("header");
        expect(param.description.length).toBeGreaterThan(20);
      }
    }
  });

  it("空 paths（测试替身）不抛错", () => {
    const spec = {
      openapi: "3.2.0",
      info: { title: "t", version: "1" },
      paths: {},
    } as unknown as OpenAPIDocument<"3.2.0">;
    expect(() => applyAppRequestHeaders(spec)).not.toThrow();
  });
});
