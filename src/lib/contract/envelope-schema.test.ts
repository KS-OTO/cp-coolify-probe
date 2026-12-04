/**
 * 信封运行期校验：用 `okEnvelope`/`failEnvelope` 的真实产物对照
 * `docs/contracts/schema/envelope.schema.json`（P1-1）。
 *
 * 为什么手写校验器：契约门禁要能在无依赖环境跑，且本文件只需要 schema 实际
 * 用到的关键字子集（`type`/`required`/`pattern`/`allOf`/`anyOf`/`if`/`$ref`…）。
 * 校验器同时用于两条方向相反的断言：真实响应必须通过，早期草案形态
 * （`tr_` 前缀 traceId、无连字符的字段名被收窄）必须被拒——否则「schema 通过」
 * 只是同义反复。
 *
 * 纯校验器实现位于 `./test-utils.ts`（测试基建，不进入生产包）。
 */
import { describe, expect, it } from "bun:test";

import { traceIdFromRequestId } from "@/lib/request-context";

import { type EnvelopeContext, type ErrorCatalogEntry, failEnvelope, okEnvelope } from "./envelope";
import { lookupReturnableError } from "./errors";
import { checkEnvelope } from "./test-utils";

/**
 * 取可返回目录条目（测试前置条件，缺失即失败）。
 *
 * @param code - 机器码
 * @returns 目录条目
 */
function requireEntry(code: string): ErrorCatalogEntry {
  const entry = lookupReturnableError(code);
  if (!entry) throw new Error(`目录缺少可返回条目 ${code}`);
  return entry;
}

/** 固定上下文（traceId 由运行期派生，与真实请求同路径） */
const requestId = "0192f0c4-6d1a-7c3e-9b2f-1a2b3c4d5e6f";
const context: EnvelopeContext = {
  requestId,
  traceId: traceIdFromRequestId(requestId),
  serverTime: "2026-11-20T00:00:00.000Z",
};

describe("成功信封", () => {
  it("运行期 traceId 与成功信封均通过 schema", () => {
    expect(context.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(checkEnvelope(okEnvelope({ items: [] }, context))).toEqual([]);
  });

  it("早期草案的 tr_ 前缀 traceId 被拒", () => {
    const legacyTraceId = `tr_${"A".repeat(26)}`;
    const errors = checkEnvelope(okEnvelope({}, { ...context, traceId: legacyTraceId }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("$.traceId");
  });

  it("多出的第 8 个顶层字段被拒", () => {
    const errors = checkEnvelope({ ...okEnvelope({}, context), extra: true });
    expect(errors).toContain("$.extra: 不允许的额外字段");
  });
});

describe("错误信封", () => {
  it("X-API-Version / Idempotency-Key 字段错误通过 schema（连字符放行）", () => {
    const envelope = failEnvelope(requireEntry("EC-54"), context, {
      fields: [
        { field: "X-API-Version", reason: "missing" },
        { field: "Idempotency-Key", reason: "invalid_field" },
        { field: "deviceIds[0]", reason: "invalid_field" },
      ],
    });
    expect(checkEnvelope(envelope)).toEqual([]);
  });

  it("data 为 null 或仅含 retryAfter 的错误信封通过", () => {
    expect(checkEnvelope(failEnvelope(requireEntry("EC-901"), context))).toEqual([]);
    expect(checkEnvelope(failEnvelope(requireEntry("EC-05"), context, { retryAfter: 30 }))).toEqual([]);
  });

  it("field 与 fields 同时出现被 dependentSchemas 拒绝", () => {
    const errors = checkEnvelope(
      failEnvelope(requireEntry("EC-55"), context, {
        field: "locale",
        fields: [{ field: "locale", reason: "unsupported" }],
      }),
    );
    expect(errors.some((error) => error.includes("$.data"))).toBe(true);
  });

  it("fields 为空数组、retryAfter 越界均被拒", () => {
    expect(checkEnvelope(failEnvelope(requireEntry("EC-55"), context, { fields: [] }))).not.toEqual([]);
    expect(checkEnvelope(failEnvelope(requireEntry("EC-05"), context, { retryAfter: 700_000 }))).not.toEqual([]);
  });
});
