/**
 * App spec 契约一致性测试（审计 §5 #1/#2/#3/#9/#13）。
 *
 * 直接读取生成产物 `src/lib/openapi/generated/app-v1.json`：它是 `openapi:generate`
 * 的离线输出，随契约评审一起提交；本测试守住"文档必须满足的硬约束"，生成器或契约
 * 改动导致漂移时立刻失败（而不是等人工读文档才发现）。
 */
import { describe, expect, it } from "bun:test";

import { APP_OPERATION_DOCS } from "./app-operation-docs";

/** 生成产物里的任意 JSON 片段 */
type Json = Record<string, unknown>;

/** 一个 operationId 及其方法/路径 */
interface Operation {
  readonly method: string;
  readonly path: string;
  readonly op: Json;
}

/** 请求体为 multipart 的上传操作（示例无法以 JSON 表达） */
const MULTIPART_ONLY = new Set(["ruleData.upload", "ruleData.overwrite"]);

/** 无响应体的成功状态（无法携带示例） */
const EMPTY_STATUSES = new Set(["204", "304"]);

/** 必须声明 `Idempotency-Key` 的操作（实现里真正校验） */
const IDEMPOTENT_OPERATIONS: readonly string[] = [
  "devices.deviceAction",
  "entries.createEntry",
  "entries.updateEntry",
  "network.putNetworkPolicy",
  "policies.createPolicy",
  "policies.renamePolicy",
];

/**
 * 读取生成产物。
 *
 * @returns App OpenAPI 文档
 */
async function loadSpec(): Promise<Json> {
  return (await Bun.file("src/lib/openapi/generated/app-v1.json").json()) as Json;
}

/**
 * 摊平所有 operation。
 *
 * @param spec - App 文档
 * @returns operation 列表
 */
function operations(spec: Json): Operation[] {
  const result: Operation[] = [];
  const methods = new Set(["get", "post", "put", "patch", "delete"]);
  for (const [path, item] of Object.entries(spec.paths as Record<string, Json>)) {
    for (const [method, op] of Object.entries(item as Record<string, Json>)) {
      if (!methods.has(method)) continue;
      result.push({ method, path, op: op as Json });
    }
  }
  return result;
}

/**
 * 取组件 schema 表。
 *
 * @param spec - App 文档
 * @returns schema 名 → schema
 */
function schemas(spec: Json): Record<string, Json> {
  const components = spec.components as Json;
  return components.schemas as Record<string, Json>;
}

/**
 * 取某操作响应里的 JSON 媒体对象。
 *
 * @param op - operation
 * @param status - 状态码
 * @returns 媒体对象（缺失时 `undefined`）
 */
function jsonMedia(op: Json, status: string): Json | undefined {
  const response = (op.responses as Record<string, Json>)[status];
  return (response?.content as Json | undefined)?.["application/json"] as Json | undefined;
}

describe("app-v1.json 契约一致性", () => {
  it("30 个操作的 summary/description 均为非空中文，且写清限流口径", async () => {
    const ops = operations(await loadSpec());
    expect(ops).toHaveLength(30);
    for (const { op } of ops) {
      const summary = op.summary as string;
      const description = op.description as string;
      expect(summary.length).toBeGreaterThan(0);
      expect(description.length).toBeGreaterThan(20);
      expect(summary).toMatch(/[\u4e00-\u9fff]/);
      expect(description).toMatch(/[\u4e00-\u9fff]/);
      expect(description).toMatch(/限流：[^。]*\d+ 请求\/(?:分钟|天)|无端点级限流/);
    }
  });

  it("每个操作声明必填 X-API-Version", async () => {
    for (const { op } of operations(await loadSpec())) {
      const params = (op.parameters ?? []) as Json[];
      const version = params.find((param) => param.name === "X-API-Version");
      expect(version).toMatchObject({ in: "header", required: true, schema: { enum: ["2"] } });
    }
  });

  it("幂等键只声明在实现校验的 6 个操作上", async () => {
    const ops = operations(await loadSpec());
    const declared = ops
      .filter(({ op }) => ((op.parameters ?? []) as Json[]).some((param) => param.name === "Idempotency-Key"))
      .map(({ op }) => op.operationId as string)
      .toSorted();
    expect(declared).toEqual([...IDEMPOTENT_OPERATIONS].toSorted());
  });

  it("除 204/304 与 multipart 上传外，每个操作都有成功响应示例", async () => {
    for (const { op } of operations(await loadSpec())) {
      const operationId = op.operationId as string;
      if (MULTIPART_ONLY.has(operationId)) continue;
      const statuses = Object.keys(op.responses as Json).filter((status) => status.startsWith("2"));
      const withBody = statuses.filter((status) => !EMPTY_STATUSES.has(status));
      if (withBody.length === 0) continue;
      expect(jsonMedia(op, withBody[0]!)?.examples).toBeDefined();
    }
  });

  it("错误 schema 收敛为 AppErrorEnvelope 三件套，data 引用 ErrorData", async () => {
    const table = schemas(await loadSpec());
    expect(Object.keys(table).toSorted()).toEqual(["AppErrorEnvelope", "ErrorData", "FieldError"]);
    const envelope = table.AppErrorEnvelope!;
    const data = (envelope.properties as Record<string, Json>).data as Json;
    expect((data as Json).anyOf).toEqual([{ type: "null" }, { $ref: "#/components/schemas/ErrorData" }]);
    expect(Object.keys(table.ErrorData!.properties as Json).toSorted()).toEqual([
      "field",
      "fields",
      "hint",
      "reason",
      "retryAfter",
    ]);
  });

  it("所有 ≥400 响应统一引用 AppErrorEnvelope（code 恒 EC-nn）", async () => {
    const spec = await loadSpec();
    for (const { op } of operations(spec)) {
      for (const [status, response] of Object.entries(op.responses as Record<string, Json>)) {
        if (!status.startsWith("4") && !status.startsWith("5")) continue;
        const schema = (response as Json).content?.["application/json"].schema as Json;
        expect(schema).toEqual({ $ref: "#/components/schemas/AppErrorEnvelope" });
      }
    }
  });

  it("有请求体的操作都声明了 413 EC-905（含诊断 EC-76 的补充说明）", async () => {
    for (const { op } of operations(await loadSpec())) {
      if (op.requestBody === undefined) continue;
      const response = (op.responses as Record<string, Json>)["413"];
      expect(response).toBeDefined();
      expect(typeof response!.description).toBe("string");
      expect(response!.description as string).toContain("EC-905");
    }
  });

  it("中文文案表与 spec 的 operationId 一一对应（新增/改名操作必须同步登记）", async () => {
    const ids = operations(await loadSpec())
      .map(({ op }) => op.operationId as string)
      .toSorted();
    expect(Object.keys(APP_OPERATION_DOCS).toSorted()).toEqual(ids);
    for (const id of ids) expect(APP_OPERATION_DOCS[id]).toBeDefined();
  });

  it("管理面三件套齐备：claim 身份字段、info 6 MiB 声明、Header 组件", async () => {
    const spec = await loadSpec();
    const claim = operations(spec).find(({ op }) => op.operationId === "devices.claim")!;
    const claimSchema = (jsonMedia(claim.op, "200")!.schema as Json).properties as Record<string, Json>;
    expect(Object.keys(claimSchema).toSorted()).toEqual(["accountId", "deviceId", "joinedAt", "reactivated"]);
    const headers = (spec.components as Json).headers as Record<string, Json>;
    expect(Object.keys(headers).toSorted()).toEqual([
      "RateLimitLimit",
      "RateLimitRemaining",
      "RateLimitReset",
      "RetryAfter",
      "XRequestId",
      "XTraceId",
    ]);
    const description = (spec.info as Json).description as string;
    expect(description).toContain("6 MiB");
    expect(description).toContain("EC-905");
  });
});
