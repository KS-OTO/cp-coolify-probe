/**
 * 策略应用回执契约单测（P2-07 / APP API-69）：路由元数据与错误映射表。
 *
 * 形态与 `snapshot-contracts.test.ts` 同口径：用官方 `getOpenAPIMeta` 读 `route()` 元数据，
 * 防止路径、状态码、鉴权在重构中漂移。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { SECURITY_DEVICE_TOKEN } from "@/extensions/internal/rule-data/openapi-base";

import {
  APPLY_CLOCK_SKEW_MS,
  APPLY_DURATION_MAX_MS,
  APPLY_ERROR_CODES,
  APPLY_ERROR_STATUS_MAP,
  APPLY_REPORT_NEXT_CHECK_SECONDS,
  APPLY_REPORT_RATE_LIMIT,
  applyContract,
  applyErrors,
} from "./apply-contracts";

describe("applyContract（策略应用回执）", () => {
  it("只有 reportPolicyApply 一个端点", () => {
    expect(Object.keys(applyContract)).toEqual(["reportPolicyApply"]);
  });

  it("路由元数据：POST /api/v1/policies/{policyId}/policy/apply-report，200，设备令牌", () => {
    const meta = getOpenAPIMeta(applyContract.reportPolicyApply) as {
      method?: string;
      path?: string;
      successStatus?: number;
      tags?: string[];
      spec?: <T extends object>(current: T) => T & { security: unknown };
    };
    expect(meta.method).toBe("POST");
    expect(meta.path).toBe("/api/v1/policies/{policyId}/policy/apply-report");
    expect(meta.successStatus).toBe(200);
    expect(meta.tags).toEqual(["policies"]);
    // `security` 由 `spec` 回调在生成期写回（静态字段不被消费）
    expect(meta.spec?.({})).toEqual({ security: [{ [SECURITY_DEVICE_TOKEN]: [] }] });
  });

  it("描述明确「不改策略对象、不改 policyRevision」", () => {
    const meta = getOpenAPIMeta(applyContract.reportPolicyApply);
    expect(meta.description).toContain("不改策略对象");
    expect(meta.description).toContain("不改 `policyRevision`");
    expect(meta.description).toContain("replayed");
  });

  it("错误码与状态：401/403/400/422/409/503/429 全覆盖", () => {
    expect(APPLY_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-04": 401,
      "EC-29": 403,
      "EC-54": 400,
      "EC-55": 422,
      "EC-36": 422,
      "EC-82": 409,
      "EC-901": 503,
      RATE_LIMITED: 429,
    });
    // 目录口径：每个码的 status 必须与整表一致
    for (const [literal, shape] of Object.entries(applyErrors)) {
      expect(shape.status).toBe(APPLY_ERROR_STATUS_MAP[literal as keyof typeof APPLY_ERROR_STATUS_MAP]);
    }
  });

  it("常量与 APP 规格一致（6 次/分、300s、5 分钟时钟窗、120s 耗时上限）", () => {
    expect(APPLY_REPORT_RATE_LIMIT).toBe(6);
    expect(APPLY_REPORT_NEXT_CHECK_SECONDS).toBe(300);
    expect(APPLY_CLOCK_SKEW_MS).toBe(300_000);
    expect(APPLY_DURATION_MAX_MS).toBe(120_000);
  });

  it("EC-54 走目录 400（APP 册写 422，属 #64 一码多态）", () => {
    expect(APPLY_ERROR_CODES.missingField).toBe("EC-54");
    expect(applyErrors["EC-54"].status).toBe(400);
  });
});
