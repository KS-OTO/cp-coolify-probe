/**
 * contracts 单测（issue #110 §3.3）：五端点 route 表与文档对齐 + 错误契约键。
 *
 * 注意：`.route()` 是 @orpc/openapi/extensions/route 的 side-effect 扩展
 * （src/server/schemas/common.ts 同款约定），rule-data contracts 无公共依赖
 * 触达该扩展，测试需显式注册一次。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  LEGACY_RULE_WRITE_RETIRED,
  ruleDataErrors,
  ruleDataContract,
  RULE_DATA_ERROR_STATUS_MAP,
  ruleFileSchema,
} from "./contracts";

/** 文档 §3.3 route 表（method + path + tags） */
const ROUTE_TABLE = [
  ["upload", "POST", "/api/v1/rules"],
  ["list", "GET", "/api/v1/rules"],
  ["downloadUrl", "GET", "/api/v1/rules/{id}/download"],
  ["overwrite", "PUT", "/api/v1/rules/{id}"],
  ["remove", "DELETE", "/api/v1/rules/{id}"],
] as const;

describe("ruleDataContract（App 五端点）", () => {
  it("路由键恰为五端点", () => {
    expect(Object.keys(ruleDataContract).toSorted()).toEqual(["downloadUrl", "list", "overwrite", "remove", "upload"]);
  });

  it("每端点 method/path/tags 与文档 §3.3 表一致", () => {
    for (const [name, method, path] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(ruleDataContract[name as keyof typeof ruleDataContract]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.tags, name).toEqual(["rule-data"]);
    }
  });

  it("每端点声明 description（≥20 字符）与 App JWT security（W2/R7 文档口径）", () => {
    for (const [name, contract] of Object.entries(ruleDataContract)) {
      const meta = getOpenAPIMeta(contract as (typeof ruleDataContract)[keyof typeof ruleDataContract]);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      // spec 回调形态：接收生成器 operation 并合并 security（同 protectedSpec 契约）
      expect(typeof meta?.spec, name).toBe("function");
      const operation = (meta?.spec as (current: object) => { security: unknown })?.({});
      expect(operation?.security, name).toEqual([{ appJwtAuth: [] }]);
    }
  });

  it("错误契约挂 ruleDataErrors 全集", () => {
    for (const [name, contract] of Object.entries(ruleDataContract)) {
      expect(Object.keys(contract["~orpc"].errorMap), name).toEqual(Object.keys(ruleDataErrors));
    }
  });
});

describe("ruleDataErrors（§2.4 模糊化错误码）", () => {
  it("恰为 8 个稳定错误码（含 legacy 退役 EC-45）", () => {
    expect(Object.keys(ruleDataErrors)).toEqual([
      "UNAUTHORIZED",
      "FORBIDDEN_BANNED",
      "NOT_FOUND",
      "VALIDATION_ERROR",
      "QUOTA_EXCEEDED",
      "RATE_LIMITED",
      "STORAGE_UNAVAILABLE",
      "EC-45",
    ]);
  });

  it("退役标记指向 403 EC-45 与条目接口", () => {
    expect(LEGACY_RULE_WRITE_RETIRED).toEqual({
      code: "EC-45",
      feature: "legacy_rule_writes",
      state: "retired",
      successor: "/api/v1/policies/{policyId}/entries",
    });
  });
});

describe("RULE_DATA_ERROR_STATUS_MAP", () => {
  it("非通用错误码 → HTTP 状态映射", () => {
    expect(RULE_DATA_ERROR_STATUS_MAP).toEqual({
      FORBIDDEN_BANNED: 403,
      "EC-45": 403,
      "EC-55": 422,
      VALIDATION_ERROR: 422,
      QUOTA_EXCEEDED: 422,
      STORAGE_UNAVAILABLE: 503,
    });
  });
});

describe("ruleFileSchema（App 端 DTO）", () => {
  const valid = {
    id: "f-1",
    name: "rules.jsonl",
    version: 1,
    sizeBytes: 10,
    lineCount: 1,
    sha256: "a".repeat(64),
    lastDeviceId: "dev-1",
    createdAtIso: "2026-01-01T00:00:00.000Z",
    updatedAtIso: "2026-01-02T00:00:00.000Z",
  };

  it("接受合法 DTO；objectKey 不在输出形状", () => {
    expect(ruleFileSchema.parse(valid)).toEqual(valid);
    expect(Object.keys(ruleFileSchema.shape)).not.toContain("objectKey");
  });

  it("sha256 非 64 位 hex 长度拒绝；version < 1 拒绝", () => {
    expect(ruleFileSchema.safeParse({ ...valid, sha256: "abc" }).success).toBe(false);
    expect(ruleFileSchema.safeParse({ ...valid, version: 0 }).success).toBe(false);
  });

  it("list 入参 limit 越界拒绝（1..50）", () => {
    const listInput = ruleDataContract.list["~orpc"].inputSchemas![0]!;
    expect(listInput["~standard"].validate({ limit: 0 }).issues).toBeDefined();
    expect(listInput["~standard"].validate({ limit: 51 }).issues).toBeDefined();
    expect(listInput["~standard"].validate({ limit: 20 }).issues).toBeUndefined();
  });
});
