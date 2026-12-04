/**
 * App operation 文案表单测（审计 §5 #9）。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { APP_OPERATION_DOCS, applyAppOperationDocs } from "./app-operation-docs";

type Json = Record<string, unknown>;

/**
 * 构造最小 spec：一个登记过的操作 + 一个未登记的操作 + 一个非方法的兄弟字段。
 *
 * @returns App spec 替身
 */
function makeSpec(): OpenAPIDocument<"3.2.0"> {
  return {
    openapi: "3.2.0",
    info: { title: "t", version: "1" },
    paths: {
      "/api/v1/devices": {
        parameters: [{ name: "X-API-Version", in: "header" }],
        get: {
          operationId: "devices.list",
          summary: "旧中文摘要",
          description: "旧中文说明",
          responses: { "200": { description: "ok" } },
        },
        post: { operationId: "devices.unregistered", summary: "未登记", responses: { "200": { description: "ok" } } },
      },
      "/api/v1/unknown": {
        get: { operationId: "unknown.op", summary: "未登记", responses: { "200": { description: "ok" } } },
      },
    },
  } as unknown as OpenAPIDocument<"3.2.0">;
}

describe("applyAppOperationDocs", () => {
  it("用中文文案覆盖已登记的 operation，并保留 responses", () => {
    const spec = makeSpec();
    applyAppOperationDocs(spec);
    const op = ((spec as unknown as Json).paths as Record<string, Record<string, Json>>)["/api/v1/devices"]!.get!;
    expect(op.summary).toBe(APP_OPERATION_DOCS["devices.list"]!.summary);
    expect(op.description).toBe(APP_OPERATION_DOCS["devices.list"]!.description);
    expect(op.description).toContain("限流：");
    expect(op.responses).toEqual({ "200": { description: "ok" } });
  });

  it("未登记的操作保持原文案（不误伤、不静默新增）", () => {
    const spec = makeSpec();
    applyAppOperationDocs(spec);
    const paths = (spec as unknown as Json).paths as Record<string, Record<string, Json>>;
    expect(paths["/api/v1/unknown"]!.get!.summary).toBe("未登记");
  });

  it("只按 operationId 覆盖，未登记的同路径方法保持原文案", () => {
    const spec = makeSpec();
    applyAppOperationDocs(spec);
    const paths = (spec as unknown as Json).paths as Record<string, Record<string, Json>>;
    expect(paths["/api/v1/devices"]!.post!.summary).toBe("未登记");
  });

  it("文案表声明了全部已知 operation 的中文摘要（含中文、长度 ≤ 60）", () => {
    for (const [id, doc] of Object.entries(APP_OPERATION_DOCS)) {
      expect(doc.summary.length).toBeGreaterThan(0);
      expect(doc.summary.length).toBeLessThanOrEqual(60);
      expect(doc.description.length).toBeGreaterThan(20);
      expect(doc.summary).toMatch(/[\u4e00-\u9fff]/);
      expect(doc.description).toMatch(/[\u4e00-\u9fff]/);
      expect(id).toMatch(/^[a-z][A-Za-z]*\.[a-z][A-Za-z]*$/);
    }
  });
});
