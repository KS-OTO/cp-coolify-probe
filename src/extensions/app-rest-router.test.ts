/**
 * 边界接线：App REST oRPC 路由（内部仓库为真实接线；导出面为空路由表）。
 */
import { describe, expect, it } from "bun:test";

import {
  DEVICE_ERROR_STATUS_MAP,
  DIAGNOSTICS_ERROR_STATUS_MAP,
  POLICY_ERROR_STATUS_MAP,
  RULE_DATA_ERROR_STATUS_MAP,
  internalAppRouter,
} from "./app-rest-router";

describe("internalAppRouter（内部接线）", () => {
  it("暴露 ruleData 域（五端点；导出面占位为空对象）", () => {
    expect(internalAppRouter.ruleData).toBeDefined();
    // 真实 procedure 键逐一断言（防"域在但端点丢"的弱接线）
    expect(Object.keys(internalAppRouter.ruleData as Record<string, unknown>).toSorted()).toEqual([
      "downloadUrl",
      "list",
      "overwrite",
      "remove",
      "upload",
    ]);
  });

  it("暴露 devices 域（P1-04/P1-05/P1-10/P1-08 + API-60 七端点）", () => {
    expect(internalAppRouter.devices).toBeDefined();
    expect(Object.keys(internalAppRouter.devices as Record<string, unknown>).toSorted()).toEqual([
      "claim",
      "consent",
      "deviceAction",
      "heartbeat",
      "list",
      "register",
      "renew",
    ]);
  });

  it("暴露 policies 域（写 + 快照 + 应用回执四端点）", () => {
    expect(internalAppRouter.policies).toBeDefined();
    expect(Object.keys(internalAppRouter.policies as Record<string, unknown>).toSorted()).toEqual([
      "createPolicy",
      "getPolicySnapshot",
      "renamePolicy",
      "reportPolicyApply",
    ]);
  });

  it("暴露 diagnostics 域（诊断包上传单端点，P3-03）", () => {
    expect(internalAppRouter.diagnostics).toBeDefined();
    expect(Object.keys(internalAppRouter.diagnostics as Record<string, unknown>)).toEqual(["uploadBundle"]);
    expect(DIAGNOSTICS_ERROR_STATUS_MAP["EC-89"]).toBe(404);
    expect(DIAGNOSTICS_ERROR_STATUS_MAP["EC-76"]).toBe(413);
    expect(DIAGNOSTICS_ERROR_STATUS_MAP.RATE_LIMITED).toBe(429);
  });

  it("域错误码 → HTTP 状态映射（VALIDATION_ERROR 422 / QUOTA_EXCEEDED 422 / FORBIDDEN_BANNED 403 / STORAGE_UNAVAILABLE 503）", () => {
    expect(RULE_DATA_ERROR_STATUS_MAP.VALIDATION_ERROR).toBe(422);
    expect(RULE_DATA_ERROR_STATUS_MAP.QUOTA_EXCEEDED).toBe(422);
    expect(RULE_DATA_ERROR_STATUS_MAP.FORBIDDEN_BANNED).toBe(403);
    expect(RULE_DATA_ERROR_STATUS_MAP.STORAGE_UNAVAILABLE).toBe(503);
  });

  it("设备域错误码 → HTTP 状态映射（EC-04 401 / EC-29 403 / EC-30 404 / EC-86·EC-98 409 / 429）", () => {
    expect(DEVICE_ERROR_STATUS_MAP["EC-04"]).toBe(401);
    expect(DEVICE_ERROR_STATUS_MAP["EC-29"]).toBe(403);
    expect(DEVICE_ERROR_STATUS_MAP["EC-30"]).toBe(404);
    expect(DEVICE_ERROR_STATUS_MAP["EC-86"]).toBe(409);
    expect(DEVICE_ERROR_STATUS_MAP["EC-98"]).toBe(409);
    expect(DEVICE_ERROR_STATUS_MAP.RATE_LIMITED).toBe(429);
  });

  it("策略域错误码 → HTTP 状态映射（EC-72 403 / EC-82·EC-98 409 / EC-55 422）", () => {
    expect(POLICY_ERROR_STATUS_MAP["EC-03"]).toBe(401);
    expect(POLICY_ERROR_STATUS_MAP["EC-29"]).toBe(403);
    expect(POLICY_ERROR_STATUS_MAP["EC-55"]).toBe(422);
    expect(POLICY_ERROR_STATUS_MAP["EC-72"]).toBe(403);
    expect(POLICY_ERROR_STATUS_MAP["EC-82"]).toBe(409);
    expect(POLICY_ERROR_STATUS_MAP["EC-98"]).toBe(409);
    expect(POLICY_ERROR_STATUS_MAP.RATE_LIMITED).toBe(429);
  });
});
