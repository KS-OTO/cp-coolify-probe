/**
 * policies 契约单测（P2-01）：route 表、security 声明、错误契约与状态映射。
 *
 * `.route()` 来自 `@orpc/openapi/extensions/route` 的 side-effect 扩展，
 * 生产侧由 contracts.ts 自行注册；本测试按 devices/rule-data 同款显式注册一次。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { POLICY_ERROR_STATUS_MAP, policiesContract } from "./contracts";

/** 文档口径路由表 */
const ROUTE_TABLE = [
  ["createPolicy", "POST", "/api/v1/policies", 201, "policies"],
  ["renamePolicy", "PATCH", "/api/v1/policies/{policyId}", 200, "policies"],
  ["getPolicySnapshot", "GET", "/api/v1/policies/{policyId}/policy", 200, "policies"],
  ["reportPolicyApply", "POST", "/api/v1/policies/{policyId}/policy/apply-report", 200, "policies"],
] as const;
describe("policiesContract（策略域：建集 / 改名 / 快照 / 应用回执）", () => {
  it("路由键恰为四端点", () => {
    expect(Object.keys(policiesContract).toSorted()).toEqual([
      "createPolicy",
      "getPolicySnapshot",
      "renamePolicy",
      "reportPolicyApply",
    ]);
  });

  it("method/path/successStatus/tags 与 APP API-58/API-11/API-68 一致", () => {
    for (const [name, method, path, successStatus, tag] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(policiesContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.successStatus, name).toBe(successStatus);
      expect(meta?.tags, name).toEqual([tag]);
    }
  });

  it("每端点 description ≥20 字符、summary 非空（OpenAPI 门禁）", () => {
    for (const [name, contract] of Object.entries(policiesContract)) {
      const meta = getOpenAPIMeta(contract);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
    }
  });

  it("两端点都要求账号 JWT（appJwtAuth）", () => {
    for (const name of ["createPolicy", "renamePolicy"] as const) {
      const meta = getOpenAPIMeta(policiesContract[name]);
      const fn = meta?.spec as ((current: object) => { security: unknown }) | undefined;
      expect(fn?.({})?.security).toEqual([{ appJwtAuth: [] }]);
    }
  });

  it("错误码 → HTTP 状态映射为冻结口径", () => {
    expect(POLICY_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-04": 401,
      "EC-29": 403,
      "EC-36": 422,
      "EC-54": 400,
      "EC-55": 422,
      "EC-72": 403,
      "EC-82": 409,
      "EC-901": 503,
      "EC-98": 409,
      RATE_LIMITED: 429,
    });
  });
});
