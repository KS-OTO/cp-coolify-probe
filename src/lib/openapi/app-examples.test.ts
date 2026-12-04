/**
 * App 示例生成单测（审计 §5 #2/#9 的示例部分）。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { applyAppExamples } from "./app-examples";

type Json = Record<string, unknown>;

/** 构造最小 spec：$ref 响应、枚举、日期、204、已有示例、深嵌套 */
function makeSpec(): OpenAPIDocument<"3.2.0"> {
  return {
    openapi: "3.2.0",
    info: { title: "t", version: "1" },
    paths: {
      "/api/v1/devices": {
        get: {
          operationId: "devices.list",
          responses: {
            "200": {
              description: "ok",
              content: { "application/json": { schema: { $ref: "#/components/schemas/DeviceList" } } },
            },
          },
        },
        post: {
          operationId: "devices.register",
          requestBody: {
            required: true,
            content: { "application/json": { schema: { $ref: "#/components/schemas/RegisterInput" } } },
          },
          responses: {
            "201": {
              description: "created",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Device" } } },
            },
          },
        },
      },
      "/api/v1/rules/{id}": {
        delete: {
          operationId: "ruleData.remove",
          responses: { "204": { description: "removed" } },
        },
      },
      "/api/v1/policies": {
        get: {
          operationId: "policies.list",
          responses: {
            "200": {
              description: "ok",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Device" },
                  examples: { success: { summary: "已存在", value: { id: "keep" } } },
                },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {},
      schemas: {
        Device: {
          type: "object",
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            kind: { type: "string", enum: ["android", "ios"] },
            createdAt: { type: "string", format: "date-time" },
            accountId: { type: "string" },
            limit: { type: "integer", minimum: 3 },
            active: { type: "boolean" },
            nested: { $ref: "#/components/schemas/Nested" },
          },
        },
        Nested: { type: "object", properties: { value: { type: "string" } } },
        DeviceList: {
          type: "object",
          properties: { items: { type: "array", items: { $ref: "#/components/schemas/Device" } } },
        },
        RegisterInput: { type: "object", properties: { deviceId: { type: "string" }, platform: { type: "string" } } },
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
 * 取示例值。
 *
 * @param media - 媒体类型对象
 * @param name - 示例名
 * @returns 示例值（缺失时 `undefined`）
 */
function exampleValue(media: Json | undefined, name: string): unknown {
  const examples = media?.examples as Record<string, Json> | undefined;
  return examples?.[name]?.value;
}

describe("applyAppExamples", () => {
  it("按响应 schema 生成成功示例（演示 ID、枚举首值、日期格式、数组单元素）", () => {
    const spec = makeSpec();
    applyAppExamples(spec);
    const responses = op(spec, "/api/v1/devices", "get").responses as Record<string, Json>;
    const media = (responses["200"]!.content as Json)["application/json"] as Json;
    const value = exampleValue(media, "success") as Json;
    const device = (value.items as Json[])[0]!;
    expect(device.id).toBe("demo01");
    expect(device.accountId).toBe("acc_demo01");
    expect(device.name).toBe("Demo policy");
    expect(device.kind).toBe("android");
    expect(device.createdAt).toBe("2026-11-22T10:00:00.000Z");
    expect(device.limit).toBe(3);
    expect(device.active).toBe(true);
    expect((device.nested as Json).value).toBe("dst_demo01");
  });

  it("请求体补 typical 示例（*Id 兜底规则）", () => {
    const spec = makeSpec();
    applyAppExamples(spec);
    const body = op(spec, "/api/v1/devices", "post").requestBody as Json;
    const value = exampleValue((body.content as Json)["application/json"] as Json, "typical") as Json;
    expect(value.deviceId).toBe("dev_demo01");
    expect(value.platform).toBe("demo");
  });

  it("204 无内容响应不生成示例", () => {
    const spec = makeSpec();
    applyAppExamples(spec);
    const responses = op(spec, "/api/v1/rules/{id}", "delete").responses as Record<string, Json>;
    expect(responses["204"]).toEqual({ description: "removed" });
  });

  it("已有 examples 的媒体不覆盖（保持实现/手写示例优先）", () => {
    const spec = makeSpec();
    applyAppExamples(spec);
    const responses = op(spec, "/api/v1/policies", "get").responses as Record<string, Json>;
    const media = (responses["200"]!.content as Json)["application/json"] as Json;
    expect(media.examples).toEqual({ success: { summary: "已存在", value: { id: "keep" } } });
  });

  it("重复施加不叠加示例（幂等）", () => {
    const spec = makeSpec();
    applyAppExamples(spec);
    applyAppExamples(spec);
    const media = ((op(spec, "/api/v1/devices", "get").responses as Record<string, Json>)["200"]!.content as Json)[
      "application/json"
    ] as Json;
    expect(Object.keys(media.examples as Json)).toEqual(["success"]);
  });

  it("覆盖联合类型、仅 properties/items 与 pattern 派生的样例", () => {
    const spec = makeSpec();
    const components = (spec as unknown as Json).components as Json;
    (components.schemas as Json).Edge = {
      type: "object",
      properties: {
        nullable: { type: ["null", "string"] },
        propsOnly: { properties: { inner: { type: "string" } } },
        itemsOnly: { items: { type: "string" } },
        digest: { type: "string", pattern: "^[a-f0-9]{64}$" },
        merged: {
          allOf: [
            { type: "object", properties: { a: { type: "string" } } },
            { type: "object", properties: { b: { type: "string" } } },
          ],
        },
        explicitNull: { type: "null" },
        nothing: {},
      },
    };
    const paths = (spec as unknown as Json).paths as Json;
    paths["/api/v1/edge"] = {
      get: {
        operationId: "edge.get",
        responses: {
          "200": {
            description: "ok",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Edge" } } },
          },
        },
      },
    };
    applyAppExamples(spec);
    const media = ((op(spec, "/api/v1/edge", "get").responses as Record<string, Json>)["200"]!.content as Json)[
      "application/json"
    ] as Json;
    const value = exampleValue(media, "success") as Json;
    expect(value.nullable).toBe("demo");
    expect(value.propsOnly).toEqual({ inner: "demo" });
    expect(value.itemsOnly).toEqual(["demo"]);
    expect(value.digest).toBe("0".repeat(64));
    expect(value.merged).toEqual({ a: "demo", b: "demo" });
    expect(value.explicitNull).toBeNull();
    expect(value.nothing).toEqual({});
  });

  it("无 paths 的文档不抛错", () => {
    const spec = {
      openapi: "3.2.0",
      info: { title: "t", version: "1" },
      paths: {},
    } as unknown as OpenAPIDocument<"3.2.0">;
    expect(() => applyAppExamples(spec)).not.toThrow();
  });
});
