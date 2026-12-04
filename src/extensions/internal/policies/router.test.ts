import { describe, expect, it } from "bun:test";

import { POLICY_ERROR_STATUS_MAP, policiesRouter } from "./router";

describe("policiesRouter（策略域接线：写 + 快照 + 应用回执）", () => {
  it("导出四端点：createPolicy / renamePolicy / getPolicySnapshot / reportPolicyApply", () => {
    expect(Object.keys(policiesRouter).toSorted()).toEqual([
      "createPolicy",
      "getPolicySnapshot",
      "renamePolicy",
      "reportPolicyApply",
    ]);
  });

  it("错误码 → HTTP 状态映射随路由导出", () => {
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
